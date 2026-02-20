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

export type conditionKind = 'if' | 'switch' | 'ternary' | 'logical' | 'method';

export type declarationsKind = 'function' | 'class' | 'const' | 'let' | 'var' | 'property' | 'method';

export interface TimeSpend {
    act: number; // actual transform time
    wct: number; // wall clock time
    wait: number; // queue wait time
}

export interface SourceMapInfo {
    fileSize: string;
    serializeTime: string;
}

export interface ImportItem {
    name: string;
    things?: Array<{ name: string; kind: ImportKind }>;
    linenum: number;
    importStatus: string;
    spend: TimeSpend;
}

export interface TSCEventCounts {
    total: number;
    inst: number;
    obj: number;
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
    estDepth: number;
    depth?: number; // objectDiagnostics uses actual depth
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
        usedList: Record<typeKind, number>;
    };
    howManyAnys?: number; // count of 'any' in the check
    estFields?: number; // for instDiagnostics
    instFreq?: number; // for instDiagnostics
    entropyLevel?: number; // for objectDiagnostics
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
    importStatus: string;
    lines: number;
    fileSize: string;
    spend: TimeSpend;
    sourceMap: SourceMapInfo;
    imports: ImportItem[];
    diagnostics: {
        tsc: TSCData;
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
    [key: string]: {
        main: Child;
        childs: Child[];
        analysis: Analysis;
    }
}

export interface bundlePkg {
    chunks: {
        [name: string]: {
            name: string,
            size: string,
            att: string,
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
        att?: string | number,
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
        obj: AST_UE
    }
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
        type: {
            [key in typeKind]: number;
        };
    };
}>;

export type ast_paylaods = {
    file: {
        name: string,
        path: string,
    }
}