/**
 * Import Visitor - Tracks static and dynamic imports
 */

export function createImportsVisitor(
    imports: any[],
    lines: string[]
): Record<string, any> {
    
    return {
        // Static imports: import x from 'module'
        ImportDeclaration(path: any) {
            const source = path.node.source.value;
            const linenum = path.node.loc?.start.line || 0;
            
            const items = path.node.specifiers.map((spec: any) => {
                let kind = 'valuable';
                if (spec.importKind === 'type' || path.node.importKind === 'type') {
                    kind = 'type';
                }
                return { name: spec.local.name, kind };
            });

            const isExist = imports.find((item: any) => item.name === source);

            if (isExist) {
                isExist.things?.push(...items);
            } else {
                imports.push({
                    name: source,
                    things: items,
                    linenum,
                    importStatus: 'static',
                });
            }
        },

        // Dynamic imports: import('module')
        CallExpression: {
            enter(path: any) {
                if (path.node.callee.type !== 'Import') return;
                
                const source = path.node.arguments[0].value;
                const linenum = path.node.loc?.start.line || 0;
                const isExist = imports.find((item: any) => item.name === source);
                
                if (!isExist) {
                    imports.push({
                        name: source,
                        linenum,
                        importStatus: 'dynamic',
                    });
                }
            }
        }
    };
}