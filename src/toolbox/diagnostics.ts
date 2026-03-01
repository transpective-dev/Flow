/**
 * diagnostics.ts — Helper functions for building TSCData from TraceDigest + AST data.
 * Keeps assign.ts clean by isolating all diagnostic computation here.
 */

import type { TraceDigest, TraceUnionEntry, UnionInfo, TSCData } from "../inspector/interface.ts";

// ── Default TSCData Builder ─────────────────────────────────────────────────
// Returns a structurally complete TSCData object with all zero/empty values.
// Used to guarantee report structure even when trace analysis fails entirely.
export function buildDefaultTSCData(): TSCData {
    return {
        total: { att: '0.00ms', wcl: '0.00ms', wait: '0.00ms' },
        linePerSeconds: 0,
        resolution: {
            Events: { total: 0, inst: 0, obj: 0, other: 0 },
            union: {
                max: 0,
                avg: { noTrimmed: 0, trimmed: 0 },
                aboveAvg: { count: 0, list: [] }
            }
        },
        instDiagnostics: { upperEchelon: [] },
        objectDiagnostics: { upperEchelon: [] },
        otherDiagnostics: { upperEchelon: [] },
        summary: { totalSpend: { inst: '0.00ms', obj: '0.00ms', other: '0.00ms' } },
        verdict: { isHealth: true, checkSpeed: 'F', slowCause: 'H' }
    };
}

// ── UpperEchelon Mapper ─────────────────────────────────────────────────────
// Transforms raw AST scope arrays (diagnos.inst or diagnos.obj) into
// the UpperEchelonItem[] shape expected by TSCData.instDiagnostics / objectDiagnostics.
//
// Each raw scope from ast_generate has: head, begin, end, conditions{}, types{}
export function mapToUpperEchelon(scopes: any[]): any[] {
    if (!scopes || !Array.isArray(scopes)) return [];

    return scopes.map(scope => {
        const cond = scope.conditions || {};

        console.log(scope.conditions);
        // Only sum standard control-flow conditions, not metadata like genericParams/isGeneric
        const standardKeys = ['if', 'switch', 'ternary', 'logical', 'method', 'loop', 'methodChain'];
        const condTotal = standardKeys.reduce((s: number, k: string) => s + (cond[k] || 0), 0);
        const mostUsedCond = standardKeys
            .filter(k => (cond[k] || 0) > 0)
            .sort((a, b) => (cond[b] || 0) - (cond[a] || 0))[0] || 'none';

        const typeCount = scope.types?.count || 0;
        const details = scope.types?.details || [];

        const usedList: Record<string, number> = {};
        let mostUses = 'none';
        let maxCount = 0;

        for (const kindEntry of details) {
            usedList[kindEntry.kind] = kindEntry.count;
            if (kindEntry.count > maxCount) {
                maxCount = kindEntry.count;
                mostUses = kindEntry.kind;
            }
        }

        const estDepth = Math.max(0, (scope.end || 0) - (scope.begin || 0));

        const ef = scope.estFields || 0;
        const dObj = scope.depth || { depth: 0, breakdown: [] };
        const nd = dObj.depth || 0;
        const gtd = dObj.breakdown?.reduce((acc: number, x: any) => {
            if (x.type === 'TSTypeReference' || x.type === 'TSTypeParameterInstantiation' || x.type === 'GenericTypeDepth') {
                return acc + x.count;
            }
            return acc;
        }, 0) || 0;

        // Base rank (1-4) per dimension
        const efRank = ef > 200 ? 4 : ef > 100 ? 3 : ef > 50 ? 2 : 1;
        const ndRank = nd > 30 ? 4 : nd > 20 ? 3 : nd > 10 ? 2 : 1;
        const gtdRank = gtd > 8 ? 4 : gtd > 5 ? 3 : gtd > 3 ? 2 : 1;
        const rank = (efRank + ndRank + gtdRank);

        // Collect reach tags
        const reach: string[] = [];
        if (efRank >= 1) reach.push(`${efRank}-F`);
        if (ndRank >= 1) reach.push(`${ndRank}-N`);
        if (gtdRank >= 1) reach.push(`${gtdRank}-G`);

        // Penalty score
        let rawPoint = rank;
        if (gtd > 8) rawPoint += 30;
        else if (gtd > 5) rawPoint += 10;
        if (nd > 30) rawPoint += 5;
        else if (nd > 20) rawPoint += 5;

        // Per-node verdict
        const entropyVerdict: 'H' | 'P' | 'C' =
            rawPoint >= 20 ? 'C' :
                rawPoint >= 10 ? 'P' :
                    rawPoint >= 5 ? 'P' : 'H';

        // Hidden property for global verdict tracking
        const computedItem = {
            head: scope.head || 'anonymous',
            beginAt: scope.begin || 0,
            endAt: scope.end || 0,
            spend: '',
            condition: {
                count: condTotal,
                mostUses: mostUsedCond,
                usedList: {
                    if: cond.if || 0,
                    switch: cond.switch || 0,
                    ternary: cond.ternary || 0,
                    logical: cond.logical || 0,
                    method: cond.method || 0,
                    methodChain: cond.methodChain || 0,
                    loop: cond.loop || 0
                }
            },
            types: {
                count: typeCount,
                mostUses,
                usedList,
                details: details.map((d: any) => ({
                    kind: d.kind,
                    line: d.line,
                    count: d.count,
                    details: d.details.map((x: any) => ({ ctx: x.ctx, count: x.count }))
                }))
            },
            estFields: ef,
            depth: dObj,
            entropyLevel: { rawPoint, reach, verdict: entropyVerdict }
        };

        // Pass rank implicitly for verdict
        Object.defineProperty(computedItem, '_rank', { value: rank, enumerable: false });
        return computedItem;
    });
}

// ── Union Info Builder ──────────────────────────────────────────────────────
// Converts raw TraceUnionEntry[] into the UnionInfo shape used by TSCData.resolution.union.
export function computeUnionInfo(unions: TraceUnionEntry[]): UnionInfo {
    if (!unions || unions.length === 0) {
        return {
            max: 0,
            avg: { noTrimmed: 0, trimmed: 0 },
            aboveAvg: { count: 0, list: [] }
        };
    }

    const counts = unions.map(u => u.count);
    const max = Math.max(...counts);
    const avgNoTrim = counts.reduce((a, b) => a + b, 0) / counts.length;

    // Trimmed avg: remove top 10% and bottom 10% outliers
    const sorted = [...counts].sort((a, b) => a - b);
    const trimN = Math.max(1, Math.floor(sorted.length * 0.1));
    const trimmed = sorted.slice(trimN, sorted.length - trimN);
    const avgTrim = trimmed.length > 0
        ? trimmed.reduce((a, b) => a + b, 0) / trimmed.length
        : avgNoTrim;

    // Above-average unions
    const aboveList = unions
        .filter(u => u.count > avgNoTrim)
        .map(u => ({
            root: u.root,
            count: u.count,
            linenum: u.linenum
        }));

    return {
        max,
        avg: {
            noTrimmed: parseFloat(avgNoTrim.toFixed(2)),
            trimmed: parseFloat(avgTrim.toFixed(2))
        },
        aboveAvg: {
            count: aboveList.length,
            list: aboveList
        }
    };
}

// ── Summary Builder ─────────────────────────────────────────────────────────
// Distributes the total check duration proportionally across inst/obj/other.
export function computeSummary(
    attMs: number,
    instCount: number,
    objCount: number,
    otherCount: number
): { inst: string; obj: string; other: string } {
    const total = instCount + objCount + otherCount || 1;
    const instMs = attMs * (instCount / total);
    const objMs = attMs * (objCount / total);
    const otherMs = Math.max(0, attMs - instMs - objMs);

    return {
        inst: instMs.toFixed(2) + 'ms',
        obj: objMs.toFixed(2) + 'ms',
        other: otherMs.toFixed(2) + 'ms'
    };
}

export function computeVerdict(
    linePerSeconds: number,
    instUE: any[],
    objUE: any[],
    otherUE: any[]
): { isHealth: boolean; checkSpeed: string; slowCause: string } {

    const slowLps = linePerSeconds > 0 && linePerSeconds < 500;

    let totalScore = 0;
    let rank2Count = 0;
    let rank3PlusCount = 0;

    const allUE = [...instUE, ...objUE, ...otherUE];
    for (const ue of allUE) {
        totalScore += (ue.entropyLevel?.rawPoint || 0);
        const rank = (ue as any)._rank || 1;
        if (rank === 2) rank2Count++;
        if (rank >= 3) rank3PlusCount++;
    }

    let isHealth = true;
    let slowCause = 'H';

    if (totalScore >= 20 && rank3PlusCount >= 2) {
        isHealth = false;
        slowCause = 'C';
    } else if (totalScore >= 10 && (rank2Count > 0 || rank3PlusCount > 0)) {
        isHealth = false;
        slowCause = 'P';
    } else if (slowLps) {
        isHealth = false;
        slowCause = 'L';
    }

    return {
        isHealth,
        checkSpeed: slowLps ? 'S' : 'F',
        slowCause
    };
}

// ── Full TSCData Builder ────────────────────────────────────────────────────
// Merges a TraceDigest (from trace_parser) with a child's AST data (diagnos)
// to produce the complete TSCData object. This is the main entry point.
export function buildFullTSCData(trace: TraceDigest, child: any): TSCData {

    const diagnos = child?.diagnos || { inst: [], obj: [], other: [] };
    const instArr: any[] = diagnos.inst || [];
    const objArr: any[] = diagnos.obj || [];
    const otherArr: any[] = diagnos.other || [];

    // ── total ──
    const att = trace.checkDuration;
    const wcl = trace.totalDuration;
    const wait = Math.max(0, wcl - att);

    // ── linePerSeconds ──
    const lines = child?.lines || 0;
    const linePerSeconds = att > 0 ? parseFloat((lines / (att / 1000)).toFixed(2)) : 0;

    // ── resolution.Events ──
    // inst = trace instantiation count (from structuredTypeRelatedTo + instantiateType) + AST inst scope count
    // obj = from AST diagnos.obj count
    const Events = {
        total: trace.traceInstantiations + instArr.length + objArr.length + otherArr.length,
        inst: trace.traceInstantiations + instArr.length,
        obj: objArr.length,
        other: otherArr.length
    };

    // ── resolution.union ──
    const union = computeUnionInfo(trace.unions);

    // ── instDiagnostics / objectDiagnostics / otherDiagnostics ──
    const instUE = mapToUpperEchelon(instArr);
    const objUE = mapToUpperEchelon(objArr);
    const otherUE = mapToUpperEchelon(otherArr);

    // ── summary ──
    const summary = computeSummary(att, Events.inst, Events.obj, Events.other);

    // ── verdict ──
    const verdict = computeVerdict(linePerSeconds, instUE, objUE, otherUE);

    return {
        total: {
            att: att.toFixed(2) + 'ms',
            wcl: wcl.toFixed(2) + 'ms',
            wait: wait.toFixed(2) + 'ms'
        },
        linePerSeconds,
        resolution: { Events, union },
        instDiagnostics: { upperEchelon: instUE },
        objectDiagnostics: { upperEchelon: objUE },
        otherDiagnostics: { upperEchelon: otherUE },
        summary: { totalSpend: summary },
        verdict
    };
}
