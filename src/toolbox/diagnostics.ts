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
            Events: { total: 0, inst: 0, obj: 0 },
            union: {
                max: 0,
                avg: { noTrimmed: 0, trimmed: 0 },
                aboveAvg: { count: 0, list: [] }
            }
        },
        instDiagnostics: { upperEchelon: [] },
        objectDiagnostics: { upperEchelon: [] },
        summary: { totalSpend: { inst: '0.00ms', obj: '0.00ms', other: '0.00ms' } },
        verdict: { isHealth: true, checkSpeed: 'fast', slowCause: 'none' }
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
        const condTotal = Object.values(cond).reduce((s: number, v: any) => s + (v || 0), 0) as number;
        const mostUsedCond = Object.entries(cond).sort((a: any, b: any) => b[1] - a[1])[0]?.[0] || 'none';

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

        const anyDetail = details.find((d: any) => d.kind === 'any');
        const howManyAnys = anyDetail ? anyDetail.count : 0;

        const estDepth = Math.max(0, (scope.end || 0) - (scope.begin || 0));

        return {
            head: scope.head || 'anonymous',
            beginAt: scope.begin || 0,
            endAt: scope.end || 0,
            estDepth,
            spend: '', // filled when trace durations are known
            condition: {
                count: condTotal,
                mostUses: mostUsedCond,
                usedList: {
                    if: cond.if || 0,
                    switch: cond.switch || 0,
                    ternary: cond.ternary || 0,
                    logical: cond.logical || 0,
                    method: cond.method || 0
                }
            },
            types: {
                count: typeCount,
                mostUses,
                usedList,
                details
            },
            howManyAnys
        };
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
    objCount: number
): { inst: string; obj: string; other: string } {
    const total = instCount + objCount || 1;
    const instMs = attMs * (instCount / total);
    const objMs = attMs * (objCount / total);
    const otherMs = Math.max(0, attMs - instMs - objMs);

    return {
        inst: instMs.toFixed(2) + 'ms',
        obj: objMs.toFixed(2) + 'ms',
        other: otherMs.toFixed(2) + 'ms'
    };
}

// ── Verdict Builder ─────────────────────────────────────────────────────────
// Rule-based health assessment. Thresholds are conservative — tune as data matures.
const LPS_THRESHOLD = 500;   // lines/s below this = slow
const INST_THRESHOLD = 50;    // > 50 inst events = heavy type usage
const ANY_THRESHOLD = 5;     // > 5 'any' usages = type-safety concern

export function computeVerdict(
    linePerSeconds: number,
    instCount: number,
    totalAnys: number
): { isHealth: boolean; checkSpeed: string; slowCause: string } {

    const slowLps = linePerSeconds > 0 && linePerSeconds < LPS_THRESHOLD;
    const heavyInst = instCount > INST_THRESHOLD;
    const manyAnys = totalAnys > ANY_THRESHOLD;

    let slowCause = 'none';
    if (heavyInst) slowCause = 'Excessive type instantiations';
    else if (manyAnys) slowCause = 'Excessive use of any';
    else if (slowLps) slowCause = 'Low lines-per-second throughput';

    return {
        isHealth: !slowLps && !heavyInst && !manyAnys,
        checkSpeed: slowLps ? 'slow' : 'fast',
        slowCause
    };
}

// ── Full TSCData Builder ────────────────────────────────────────────────────
// Merges a TraceDigest (from trace_parser) with a child's AST data (diagnos)
// to produce the complete TSCData object. This is the main entry point.
export function buildFullTSCData(trace: TraceDigest, child: any): TSCData {

    const diagnos = child?.diagnos || { inst: [], obj: [] };
    const instArr: any[] = diagnos.inst || [];
    const objArr: any[] = diagnos.obj || [];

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
        total: trace.traceInstantiations + instArr.length + objArr.length,
        inst: trace.traceInstantiations + instArr.length,
        obj: objArr.length
    };

    // ── resolution.union ──
    const union = computeUnionInfo(trace.unions);

    // ── instDiagnostics / objectDiagnostics ──
    const instUE = mapToUpperEchelon(instArr);
    const objUE = mapToUpperEchelon(objArr);

    // ── summary ──
    const summary = computeSummary(att, Events.inst, Events.obj);

    // ── verdict ──
    const totalAnys = instUE.reduce((s: number, item: any) => s + (item.howManyAnys || 0), 0);
    const verdict = computeVerdict(linePerSeconds, Events.inst, totalAnys);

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
        summary: { totalSpend: summary },
        verdict
    };
}
