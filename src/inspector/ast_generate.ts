import { parentPort, workerData } from "worker_threads";

import { parse } from '@babel/parser';
// parse ast
import babelTraverse from '@babel/traverse';

const traverse = (babelTraverse as any).default || babelTraverse;
// traverse ast
import type { AST, Child, TimeSpend } from "./interface.ts";
import toolbox from "../toolbox/converter.ts";

// types


if (parentPort) {
    parentPort.on('message', async (task: {
        code: string,
        payloads: any
    }) => {

        await new Promise((resolve, reject) => {

            console.log('disposing...');

            try {

                const ast = parse(task.code, {
                    sourceType: 'module',
                    plugins: ['jsx', 'typescript']
                });

                const code = task.code;
                const payloads = task.payloads;
                const objects: any[] = [];
                const instantiations: any[] = [];
                let currentScope: any = null;
                const lines = code.split(/\r?\n/);
                const linesNoSpace = lines.map(line => line.trim());

                const data: AST = {
                    fileName: payloads.file.name || "Unknown",
                    filePath: payloads.file.path?.replace(/\\/g, '/') || "Unknown",
                    kind: toolbox.fileKindDetector(payloads.file.path?.replace(/\\/g, '/') || "Unknown"),
                    lines: lines.length,
                    fileSize: toolbox.sizeConverter(Buffer.byteLength(code)),
                    imports: [],
                    diagnos: { inst: [], obj: [] }
                };

                traverse(ast, {

                    ImportDeclaration(path: any) {
                        const source = path.node.source.value;
                        console.log('filename and code: ', source, lines.length)
                        const getContent = linesNoSpace[path.node.loc?.start.line - 1];
                        const linenum = lines.findIndex(line => line === getContent) + 1;
                        const items = path.node.specifiers.map((spec: any) => {
                            let kind: any = 'valuable';
                            if (spec.importKind === 'type') kind = 'type';
                            else if (path.node.importKind === 'type') kind = 'type';
                            return { name: spec.local.name, kind };
                        });

                        const isExist = [...data.imports].find((item: any) => item.name === source);
                        const spend: TimeSpend = { act: 0, wct: 0, wait: 0 };

                        if (isExist) {
                            isExist.things?.push(items[0]);
                            isExist.spend.act += spend.act;
                            isExist.spend.wct += spend.wct;
                            isExist.spend.wait += spend.wait;

                        } else {
                            data.imports.push({
                                name: source,
                                things: items,
                                linenum: linenum,
                                importStatus: 'static',
                                spend: spend
                            });
                        }
                    },

                    "TSInterfaceDeclaration|TSTypeAliasDeclaration|ClassDeclaration": {
                        enter(path: any) {
                            const scope = {
                                head: lines[path.node.loc?.start.line - 1]?.trim() || "anonymous",
                                begin: path.node.loc?.start.line || 0,
                                end: path.node.loc?.end.line || 0,
                                conditions: {},
                                types: {}
                            };
                            objects.push(scope);
                            currentScope = scope;
                        },
                        exit() {
                            currentScope = null;
                        }
                    },

                    "TSTypeReference|TSExpressionWithTypeArguments|TSMappedType|NewExpression": {

                        enter(path: any) {
                            if (!path.node.typeParameters) return; // only get typeParameters
                            const scope = {
                                head: lines[path.node.loc?.start.line - 1]?.trim() || "anonymous",
                                begin: path.node.loc?.start.line || 0,
                                end: path.node.loc?.end.line || 0,
                                conditions: {},
                                types: {}
                            };
                            instantiations.push(scope);
                            currentScope = scope;
                        },
                        exit() {
                            currentScope = null;
                        }
                    },

                    // conditions and types check

                    IfStatement() {
                        if (currentScope) {
                            currentScope.conditions.if ? currentScope.conditions.if++ : currentScope.conditions['if'] = 1;
                        };
                    },
                    SwitchStatement() {
                        if (currentScope) {
                            currentScope.conditions.switch ? currentScope.conditions.switch++ : currentScope.conditions['switch'] = 1;
                        }
                    },
                    ConditionalExpression() {
                        if (currentScope) {
                            currentScope.conditions.ternary ? currentScope.conditions.ternary++ : currentScope.conditions['ternary'] = 1;
                        }
                    },
                    LogicalExpression() {
                        if (currentScope) {
                            currentScope.conditions.logical ? currentScope.conditions.logical++ : currentScope.conditions['logical'] = 1;
                        }
                    },

                    CallExpression: {
                        enter(path: any) {
                            if (currentScope && path.node.callee.type === 'MemberExpression') {
                                currentScope.conditions.method ? currentScope.conditions.method++ : currentScope.conditions.method = 1;
                            }

                            if (path.node.typeParameters) {
                                const scope = {
                                    head: lines[path.node.loc?.start.line - 1]?.trim() || "anonymous",
                                    begin: path.node.loc?.start.line || 0,
                                    end: path.node.loc?.end.line || 0,
                                    conditions: {},
                                    types: {}
                                };
                                instantiations.push(scope);
                                currentScope = scope;
                            }

                            if (path.node.callee.type === 'Import') {
                                const source = path.node.arguments[0].value || linesNoSpace[path.node.loc?.start.line - 1];
                                const linenum = linesNoSpace.findIndex(line => line.includes(source)) + 1;
                                const isExist = [...data.imports].find((item: any) => item.name === source);
                                const spend: TimeSpend = { act: 0, wct: 0, wait: 0 };

                                if (isExist) {
                                    isExist.spend.act += spend.act;
                                    isExist.spend.wct += spend.wct;
                                    isExist.spend.wait += spend.wait;

                                } else {
                                    data.imports.push({
                                        name: source,
                                        linenum: linenum,
                                        importStatus: 'dynamic',
                                        spend: spend
                                    });
                                }
                            }
                        },
                        exit(path: any) {
                            if (path.node.typeParameters) {
                                currentScope = null;
                            }
                        }
                    },

                    TSStringKeyword() {
                        if (currentScope) {
                            currentScope.types.string ? currentScope.types.string++ : currentScope.types.string = 1;
                        }
                    },
                    TSNumberKeyword() {
                        if (currentScope) {
                            currentScope.types.number ? currentScope.types.number++ : currentScope.types.number = 1;
                        }
                    },
                    TSBooleanKeyword() {
                        if (currentScope) {
                            currentScope.types.boolean ? currentScope.types.boolean++ : currentScope.types.boolean = 1;
                        }
                    },
                    TSAnyKeyword() {
                        if (currentScope) {
                            currentScope.types.any ? currentScope.types.any++ : currentScope.types.any = 1;
                        }
                    },
                    TSUnknownKeyword() {
                        if (currentScope) {
                            currentScope.types.unknown ? currentScope.types.unknown++ : currentScope.types.unknown = 1;
                        }
                    },
                    TSNeverKeyword() {
                        if (currentScope) {
                            currentScope.types.never ? currentScope.types.never++ : currentScope.types.never = 1;
                        }
                    },
                    TSVoidKeyword() {
                        if (currentScope) {
                            currentScope.types.void ? currentScope.types.void++ : currentScope.types.void = 1;
                        }
                    },
                    TSNullKeyword() {
                        if (currentScope) {
                            currentScope.types.null ? currentScope.types.null++ : currentScope.types.null = 1;
                        }
                    },
                    TSUndefinedKeyword() {
                        if (currentScope) {
                            currentScope.types.undefined ? currentScope.types.undefined++ : currentScope.types.undefined = 1;
                        }
                    },
                    TSObjectKeyword() {
                        if (currentScope) {
                            currentScope.types.object ? currentScope.types.object++ : currentScope.types.object = 1;
                        }
                    },
                    TSArrayType() {
                        if (currentScope) {
                            currentScope.types.array ? currentScope.types.array++ : currentScope.types.array = 1;
                        }
                    },
                    TSFunctionType() {
                        if (currentScope) {
                            currentScope.types.function ? currentScope.types.function++ : currentScope.types.function = 1;
                        }
                    },
                    TSIntersectionType() {
                        if (currentScope) {
                            currentScope.types.intersection ? currentScope.types.intersection++ : currentScope.types.intersection = 1;
                        }
                    },
                    TSTupleType() {
                        if (currentScope) {
                            currentScope.types.tuple ? currentScope.types.tuple++ : currentScope.types.tuple = 1;
                        }
                    },
                    TSLiteralType() {
                        if (currentScope) {
                            currentScope.types.literal ? currentScope.types.literal++ : currentScope.types.literal = 1;
                        }
                    },
                });

                data.diagnos.inst = instantiations;
                data.diagnos.obj = objects;

                resolve(
                    (() => {
                        console.log('assign successfully');
                        parentPort!.postMessage({ success: true, data });
                    })()
                );

            } catch (error) {
                reject(
                    (() => {
                        console.log(error);
                        parentPort!.postMessage({ success: false, error: (error as Error).message });
                    })()
                );
            }
        });
    });
};