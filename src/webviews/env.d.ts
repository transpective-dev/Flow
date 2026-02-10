declare module "*.vue" {
    import { DefineComponent } from "vue";
    const component: DefineComponent<{}, {}, any>;
    export default component;
}

declare module '@babel/traverse' {
    import { Node } from '@babel/types';
    export default function traverse(
        ast: Node,
        visitor: { [key: string]: (path: any) => void }
    ): void;
}

declare module 'stream-chain' {
    import { Duplex } from 'node:stream';
    export default class Chain extends Duplex {
        constructor(streams: any[]);
    }
}
declare module 'stream-json/Parser' {
    export function parser(): any;
}
declare module 'stream-json/streamers/StreamArray' {
    export function streamArray(): any;
}