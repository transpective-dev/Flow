export type FileKind =
    | 'Javascript-file'
    | 'Typescript-file'
    | 'Node-Module'
    | 'Typescript-Declaration'
    | 'Vue-SFC'
    | 'JSON-Configuration'
    | 'Virtual-Internal'
    | 'Web-Asset'
    | 'Not exist in Kind-Preset';

export type ImportKind =
    | 'function'
    | 'valuable'
    | 'class'
    | 'interface'
    | 'type'
    | 'enum'
    | 'namespace';

export type typeKind =
    | 'string'
    | 'number'
    | 'boolean'
    | 'any'
    | 'unknown'
    | 'never'
    | 'void'
    | 'null'
    | 'undefined'
    | 'object'
    | 'array'
    | 'function'
    | 'union'
    | 'intersection'
    | 'tuple'
    | 'literal';

export type conditionKind = 'if' | 'switch' | 'ternary' | 'logical' | 'method' | 'loop' | 'methodChain';

export type declarationsKind = 'function' | 'class' | 'const' | 'let' | 'var' | 'property' | 'method';

export interface TimeSpend {
    act: number; // actual transform time
    wct: number; // wall clock time
    wait: number; // queue wait time
}

export interface SourceMapInfo {
    fileSize: string;
    serializeTime: string;
    pluginName: string;        // which plugin produced this sourcemap
    mappingsLength: number;    // length of the mappings string (transformation complexity)
}

export interface ImportItem {
    name: string;
    things?: Array<{ name: string; kind: ImportKind; spend: number }>;
    linenum: number;
    importStatus: string;
    spend: number; // total wct for this import (sum of things[].spend)
}

export interface TSCEventCounts {
    total: number;
    inst: number;
    obj: number;
    other: number;
}

export interface UnionInfo {
    max: number;
    avg: {
        noTrimmed: number;
        trimmed: number;
    };
    aboveAvg: {
        count: number;
        list: Array<{
            root: string;
            count: number;
            linenum: number;
        }>;
    };
}

export interface UpperEchelonItem {
    head: string;
    beginAt: number;
    endAt: number;
    depth?: {
        depth: number;
        breakdown: Array<{ type: string; count: number }>;
    };
    spend: string;
    condition: {
        count: number;
        mostUses: string;
        usedList: {
            if: number;
            switch: number;
            ternary: number;
            logical: number;
            method: number;
        };
    };
    types: {
        count: number;
        mostUses: string;
        usedList: Record<string, number>;
        details: Array<{
            kind: string;
            line: number[];
            count: number;
            details: Array<{
                ctx: string;
                count: number;
            }>;
        }>;
    };
    estFields?: number;
    instFreq?: number;
    entropyLevel?: {
        rawPoint: number; // total entropy score
        reach: string[];  // which thresholds were hit, e.g. ["3-G", "2-N"]
        verdict: 'H' | 'P' | 'C'; // H=healthy P=potential C=critical
    };
}

export interface TSCData {
    total: {
        att: string;
        wcl: string; // Note: 'wcl' in md, likely 'wct' but keeping faithful to md or correcting? 'wcl' might be typo for wct. Let's use string for now.
        wait: string;
    };
    linePerSeconds: number;
    resolution: {
        Events: TSCEventCounts;
        union: UnionInfo;
    };
    instDiagnostics: {
        upperEchelon: UpperEchelonItem[];
    };
    objectDiagnostics: {
        upperEchelon: UpperEchelonItem[];
    };
    otherDiagnostics: {
        upperEchelon: UpperEchelonItem[];
    };
    summary: {
        totalSpend: {
            inst: string;
            obj: string;
            other: string;
        };
    };
    verdict: {
        isHealth: boolean;
        checkSpeed: string;
        slowCause: string;
    };
}

export interface Child {
    fileName: string;
    filePath: string;
    kind: FileKind;
    linenum: number;
    lines: number;
    fileSize: string;
    spend: TimeSpend;
    sourceMap: SourceMapInfo;
    imports: ImportItem[];
    diagnostics: {
        tsc: TSCData;
    };
    diagnos?: {
        inst: AST_UE,
        obj: AST_UE,
        other: AST_UE
    };
}

export interface Analysis {
    kinds: {
        JSF: number;
        TSF: number;
        NDM: number;
        TSD: number;
        VUE: number;
        JSN: number;
        VIN: number;
        WEB: number;
    };
    perfConcentration: number;
    topImporters: Array<{ path: string; count: number }>;
    aboveOfAverage: {
        percentage: number;
        list: Array<{ name: string; path: string }>;
    };
}

export interface Report {
    entrypoint: {
        entrypoint: string[];
        count: number;
    };
    totalProjectSpend?: string; // total wall-clock from buildStart to generateBundle output
    bundles: bundlePkg;
    failedToInspect: {
        list: Array<{
            name: string;
            path: string;
        }>;
        count: number;
    };
    bundle: bundle;
}

export interface bundle {
    main: Child;
    childs: Child[];
    analysis: Analysis;
    entrySpend?: string; // total wct for this entry's complete analysis lifecycle
}

export interface bundlePkg {
    chunks: {
        [name: string]: {
            name: string,
            size: string,
            renderSpend: string,
            disposeSpeed: string,
        }
    },
    assets: { // no provides for dispose Time data is because they havent
        filecount: number,
        filesize: number | string,
        upperEchelon: {
            size: {
                [name: string]: string
            }
        }
    },
    pkg: {
        name: string,
        path: string,
        filecount?: number,
        size?: string | number,
        generateSpend?: string | number,
        disposeSpeed?: string | number,
        fetchFailed?: number
    }
}

// for ast 

export interface AST {
    fileName: string;
    filePath: string;
    kind: FileKind;
    lines: number;
    fileSize: string;
    imports: ImportItem[];
    diagnos: {
        inst: AST_UE,
        obj: AST_UE,
        other: AST_UE
    };
    _actMs?: number; // internal: pure Worker cpu time (ms), stripped before final report
}

type AST_UE = Array<{
    head: string,
    begin: number,
    end: number,
    lines: number,
    conditions: {
        [key in conditionKind]: number;
    };
    types: {
        count: number;
        details: Array<{
            kind: string;
            line: number[];
            count: number;
            details: Array<{
                ctx: string;
                count: number;
            }>;
        }>;
    };
}>;

export type ast_paylaods = {
    file: {
        name: string,
        path: string,
    }
}

// Per-file digest extracted from TSC's --generateTrace output.
// Combines timing from trace.json and type structure analysis from types.json.
// This is the raw data carrier; computed fields (linePerSeconds, verdict, etc.)
// are derived in assign.ts during Phase 3.
export interface TraceDigest {
    file: string;               // trimmed file name (e.g. "pretest.ts")

    // ── Duration fields (from trace.json) ──
    checkDuration: number;      // checkSourceFile duration (ms)
    parseDuration: number;      // parseSourceFile duration (ms)
    bindDuration: number;       // bindSourceFile duration (ms)
    emitDuration: number;       // emitSourceFile duration (ms)
    totalDuration: number;      // sum of all four phases (ms)

    // ── Type instantiation count (from trace.json) ──
    // Number of structuredTypeRelatedTo + instantiateType events where this file appears
    traceInstantiations: number;
    // Number of instantiateType events specifically (subset of traceInstantiations)
    instantiateTypeCount: number;

    // ── Union info (from types.json) ──
    // Extracted union type member counts found during type checking of this file
    unions: TraceUnionEntry[];
    diagnos?: {
        inst: AST_UE,
        obj: AST_UE
    }
}

// Individual union type detected during trace analysis
export interface TraceUnionEntry {
    root: string;               // type name or expression head
    count: number;              // number of union members
    linenum: number;            // approximate line number (0 if unknown)
}