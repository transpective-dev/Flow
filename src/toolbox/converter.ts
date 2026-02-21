const microSecFormatter = (duration: number) => {
    let toReturn: {
        duration: number,
        unit: string
    } = {
        duration: Math.trunc(duration / 1000),
        unit: 'ms'
    };
    return toReturn;
};

const sizeConverter = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
    return `${(size / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

const fileKindDetector = (p: string) => {
    if (p.startsWith('\0')) return 'Virtual-Internal';
    if (p.includes('node_modules')) return 'Node-Module';
    if (/\.d\.[mc]?ts$/.test(p)) return 'Typescript-Declaration';
    if (/\.(ts|mts|cts|tsx)$/.test(p)) return 'Typescript-file';
    if (/\.(js|mjs|cjs|jsx)$/.test(p)) return 'Javascript-file';
    if (p.endsWith('.vue')) return 'Vue-SFC';
    if (/\.json[c5]?$/.test(p)) return 'JSON-Configuration';
    if (/\.(css|scss|sass|less|png|jpg|jpeg|gif|svg|webp|ico)$/.test(p)) return 'Web-Asset';
    return 'Not exist in Kind-Preset';
};

const trimFileName = (path: string) => {
    return path.split(/[\\/]/).pop() || "";
};

const calcMultiplier = (time: number) => {
    if (time === 0) return 0;
    return time / 1000;
};

const isPluginContext = (ctx: unknown): ctx is { getModuleInfo: Function } => {
    return !!ctx && typeof ctx === 'object' && 'getModuleInfo' in ctx && typeof (ctx as any).getModuleInfo === 'function';
};

export default {
    msFormat: microSecFormatter,
    sizeConverter,
    fileKindDetector,
    trimFileName,
    calcMultiplier,
    isPluginContext
};