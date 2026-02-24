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
                // Use a stack to track nested AST scopes without dropping context on exit
                const scopeStack: any[] = [];
                const currentScope = () => scopeStack.length > 0 ? scopeStack[scopeStack.length - 1] : null;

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

                    "TSInterfaceDeclaration|TSTypeAliasDeclaration|ClassDeclaration|TSTypeReference|TSExpressionWithTypeArguments|TSMappedType|NewExpression": {
                        enter(path: any) {
                            const scope = {
                                head: lines[path.node.loc?.start.line - 1]?.trim() || "anonymous",
                                begin: path.node.loc?.start.line || 0,
                                end: path.node.loc?.end.line || 0,
                                conditions: {},
                                types: {}
                            };
                            objects.push(scope);
                            scopeStack.push(scope);
                        },
                        exit() {
                            scopeStack.pop();
                        }
                    },

                    // conditions and types check

                    IfStatement() {
                        const s = currentScope();
                        if (s) s.conditions.if ? s.conditions.if++ : s.conditions['if'] = 1;
                    },
                    SwitchStatement() {
                        const s = currentScope();
                        if (s) s.conditions.switch ? s.conditions.switch++ : s.conditions['switch'] = 1;
                    },
                    ConditionalExpression() {
                        const s = currentScope();
                        if (s) s.conditions.ternary ? s.conditions.ternary++ : s.conditions['ternary'] = 1;
                    },
                    LogicalExpression() {
                        const s = currentScope();
                        if (s) s.conditions.logical ? s.conditions.logical++ : s.conditions['logical'] = 1;
                    },

                    CallExpression: {
                        enter(path: any) {
                            const cs = currentScope();
                            if (cs && path.node.callee.type === 'MemberExpression') {
                                cs.conditions.method ? cs.conditions.method++ : cs.conditions.method = 1;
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
                                scopeStack.push(scope);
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
                                scopeStack.pop();
                            }
                        }
                    },

                    TSStringKeyword() {
                        const s = currentScope();
                        if (s) s.types.string ? s.types.string++ : s.types.string = 1;
                    },
                    TSNumberKeyword() {
                        const s = currentScope();
                        if (s) s.types.number ? s.types.number++ : s.types.number = 1;
                    },
                    TSBooleanKeyword() {
                        const s = currentScope();
                        if (s) s.types.boolean ? s.types.boolean++ : s.types.boolean = 1;
                    },
                    TSAnyKeyword() {
                        const s = currentScope();
                        if (s) s.types.any ? s.types.any++ : s.types.any = 1;
                    },
                    TSUnknownKeyword() {
                        const s = currentScope();
                        if (s) s.types.unknown ? s.types.unknown++ : s.types.unknown = 1;
                    },
                    TSNeverKeyword() {
                        const s = currentScope();
                        if (s) s.types.never ? s.types.never++ : s.types.never = 1;
                    },
                    TSVoidKeyword() {
                        const s = currentScope();
                        if (s) s.types.void ? s.types.void++ : s.types.void = 1;
                    },
                    TSNullKeyword() {
                        const s = currentScope();
                        if (s) s.types.null ? s.types.null++ : s.types.null = 1;
                    },
                    TSUndefinedKeyword() {
                        const s = currentScope();
                        if (s) s.types.undefined ? s.types.undefined++ : s.types.undefined = 1;
                    },
                    TSObjectKeyword() {
                        const s = currentScope();
                        if (s) s.types.object ? s.types.object++ : s.types.object = 1;
                    },
                    TSArrayType() {
                        const s = currentScope();
                        if (s) s.types.array ? s.types.array++ : s.types.array = 1;
                    },
                    TSFunctionType() {
                        const s = currentScope();
                        if (s) s.types.function ? s.types.function++ : s.types.function = 1;
                    },
                    TSIntersectionType() {
                        const s = currentScope();
                        if (s) s.types.intersection ? s.types.intersection++ : s.types.intersection = 1;
                    },
                    TSTupleType() {
                        const s = currentScope();
                        if (s) s.types.tuple ? s.types.tuple++ : s.types.tuple = 1;
                    },
                    TSLiteralType() {
                        const s = currentScope();
                        if (s) s.types.literal ? s.types.literal++ : s.types.literal = 1;
                    },
                });

                data.diagnos.inst = instantiations;
                data.diagnos.obj = objects;

                console.log(data);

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