import type { AST, TimeSpend } from "../inspector/interface.ts";
import toolbox from "./converter.ts";

/**
 * AST 工具函数集合
 * 用于 TypeScript 代码分析和类型检查
 */

// ==================== 类型追踪判断 ====================

/**
 * 判断是否应该追踪该节点 (过滤数组、集合、简单类型)
 */
export function shouldTrack(node: any): boolean {
    const type = node.type;

    // === 对象与结构类 ===
    if (type === 'ObjectExpression') return true; // 捕获 const obj = {}
    if (type === 'TSTypeLiteral') return true;    // 类型字面量 { a: number }

    // === 接口与类型声明 ===
    if (type === 'TSInterfaceDeclaration') return true;
    if (type === 'TSTypeAliasDeclaration') {
        // 排除纯联合类型别名 (type A = 'a' | 'b')，除非包含对象
        const inner = node.typeAnnotation?.type;
        if (inner === 'TSUnionType') {
            // 如果联合类型里包含 TSTypeLiteral (对象)，则保留
            const hasObject = node.typeAnnotation.types?.some((t: any) =>
                t.type === 'TSTypeLiteral' || t.type === 'ObjectExpression'
            );
            if (!hasObject) return false;
        }
        return true;
    }

    // === 复合类型 ===
    if (type === 'TSMappedType') return true;
    if (type === 'TSIntersectionType') return true; // 捕获 &
    if (type === 'TSUnionType') return true;        // 捕获 |
    if (type === 'TSConditionalType') return true;  // 条件类型 T extends U ? X : Y
    if (type === 'TSInferType') return true;        // 推断类型 infer T
    if (type === 'TSTupleType') return true;        // 元组类型 [number, string]
    if (type === 'TSFunctionType') return true;     // 函数类型 (a: number) => void

    // === 类型引用与泛型 ===
    if (type === 'TSTypeReference') {
        // 仅追踪带泛型参数的引用 (type<T>)
        return !!node.typeParameters;
    }
    if (type === 'TSImportType') return true;       // import() 类型
    if (type === 'TSIndexedAccessType') return true; // T[K] 索引访问

    // === 类型断言与转换 ===
    if (type === 'TSAsExpression') return true;     // as 断言
    if (type === 'TSTypeAssertion') return true;    // <T>expr 断言
    if (type === 'TSNonNullExpression') return true; // ! 非空断言
    if (type === 'TSSatisfiesExpression') return true; // satisfies 运算符

    // === 实例化与调用 ===
    if (type === 'NewExpression') {
        // 排除集合类，只保留对象类实例化
        const calleeName = node.callee?.name;
        const excludeList = ['Array', 'Set', 'Map', 'WeakMap', 'WeakSet', 'Promise'];
        if (calleeName && excludeList.includes(calleeName)) return false;
        return true;
    }

    // === 泛型调用 ===
    if (type === 'CallExpression' && node.typeParameters) {
        return true;
    }

    return false;
}

// ==================== 作用域记录创建 ====================

/**
 * 创建 Scope 记录对象
 */
export function createScopeRecord(node: any, category: 'obj' | 'inst', lines: string[]): any {
    const record = {
        category,
        head: lines[node.loc?.start.line - 1]?.trim() || "anonymous",
        begin: node.loc?.start.line || 0,
        end: node.loc?.end.line || 0,
        conditions: analyzeConditions(node),
        types: extractTypes(node)
    };
    // 执行深度类型分析
    analyzeTypeDepth(node, record);
    return record;
}

// ==================== 条件分析 ====================

/**
 * 严格化内部检查 (分析性能特征)
 */
export function analyzeConditions(node: any): Record<string, any> {
    const conditions: Record<string, any> = {};

    // 对象字面量分析
    if (node.type === 'ObjectExpression') {
        const props = node.properties || [];
        conditions.propCount = props.length;
        // 检测嵌套 (TSC 推断成本指数上升点)
        const hasNested = props.some((p: any) => p.value?.type === 'ObjectExpression');
        if (hasNested) conditions.nestedLevel = 'deep';
        if (props.length > 5) conditions.isLargeDict = true;
    }

    // 交叉类型 (&)
    if (node.type === 'TSIntersectionType') {
        conditions.isIntersection = true;
        conditions.mergeCost = node.types?.length || 0;
    }

    // 联合类型 (|)
    if (node.type === 'TSUnionType') {
        conditions.isUnion = true;
        conditions.branchCount = node.types?.length || 0;
        if (node.types?.length > 3) conditions.checkPressure = 'high';
    }

    // 泛型实例化
    if (node.typeParameters) {
        conditions.isGeneric = true;
        conditions.paramCount = node.typeParameters.params?.length || 0;
    }

    // 映射类型
    if (node.type === 'TSMappedType') {
        conditions.isMapped = true;
        conditions.complexity = 'high';
    }

    // 类型断言 (as)
    if (node.type === 'TSAsExpression') {
        conditions.isAsAssertion = true;
        conditions.assertedType = node.typeAnnotation?.type || 'unknown';
    }

    // 类型断言语法 (<T>expr)
    if (node.type === 'TSTypeAssertion') {
        conditions.isTypeAssertion = true;
        conditions.assertedType = node.typeAnnotation?.type || 'unknown';
    }

    // 非空断言 (!)
    if (node.type === 'TSNonNullExpression') {
        conditions.isNonNull = true;
    }

    // satisfies 运算符
    if (node.type === 'TSSatisfiesExpression') {
        conditions.isSatisfies = true;
        conditions.satisfiedType = node.typeAnnotation?.type || 'unknown';
    }

    // 条件类型
    if (node.type === 'TSConditionalType') {
        conditions.isConditional = true;
        conditions.conditionalComplexity = 'high';
    }

    // 推断类型
    if (node.type === 'TSInferType') {
        conditions.isInfer = true;
    }

    // 索引访问类型
    if (node.type === 'TSIndexedAccessType') {
        conditions.isIndexedAccess = true;
    }

    // 元组类型
    if (node.type === 'TSTupleType') {
        conditions.isTuple = true;
        conditions.tupleLength = node.elementTypes?.length || 0;
    }

    // 函数类型
    if (node.type === 'TSFunctionType') {
        conditions.isFunctionType = true;
        conditions.paramCount = node.params?.length || 0;
    }

    return conditions;
}

// ==================== 类型提取 ====================

/**
 * 提取类型名称
 */
export function extractTypes(node: any): Record<string, string> {
    const types: Record<string, string> = {};
    if (node.id?.name) types.name = node.id.name;
    if (node.typeName?.name) types.ref = node.typeName.name;
    if (node.callee?.name) types.callee = node.callee.name;
    return types;
}

// ==================== 深度类型分析 ====================

/**
 * 深度类型分析：对节点关联的类型进行递归遍历
 */
export function analyzeTypeDepth(node: any, record: any) {
    // 类型声明：遍历 typeAnnotation
    if (node.typeAnnotation) {
        traverseTypeNode(node.typeAnnotation, record);
    }
    // 类型别名：遍历右侧类型
    if (node.type === 'TSTypeAliasDeclaration' && node.typeAnnotation) {
        traverseTypeNode(node.typeAnnotation, record);
    }
    // 接口：遍历 body 成员
    if (node.type === 'TSInterfaceDeclaration' && node.body?.body) {
        for (const member of node.body.body) {
            traverseTypeNode(member, record);
        }
    }
    // 泛型调用/实例化：遍历 typeParameters
    if (node.typeParameters) {
        for (const param of node.typeParameters.params || []) {
            traverseTypeNode(param, record);
        }
    }
    // 变量声明带类型注解
    if (node.id?.typeAnnotation) {
        traverseTypeNode(node.id.typeAnnotation, record);
    }
}

// ==================== 递归类型遍历器 ====================

/**
 * 递归类型遍历器：深度提取嵌套类型结构
 */
export function traverseTypeNode(node: any, record: any, depth: number = 0) {
    if (!node || depth > 50) return; // 防止无限递归

    const type = node.type;

    // 记录当前节点类型
    if (type) {
        // 标准化类型名称
        let typeName = type;
        if (type.startsWith('TS')) {
            typeName = type.slice(2);
        }
        // 驼峰转小写 + 下划线格式
        typeName = typeName.replace(/([A-Z])/g, (m: string) => '_' + m.toLowerCase()).replace(/^_/, '');

        updateTypeCount(record, typeName);
    }

    // 递归遍历子类型节点
    // 1. 泛型参数 (TypeReference, CallExpression 等)
    if (node.typeParameters?.params) {
        for (const param of node.typeParameters.params) {
            traverseTypeNode(param, record, depth + 1);
        }
    }

    // 2. 联合/交叉类型的成员
    if (node.types) {
        for (const t of node.types) {
            traverseTypeNode(t, record, depth + 1);
        }
    }

    // 3. 数组元素类型
    if (node.elementType) {
        traverseTypeNode(node.elementType, record, depth + 1);
    }

    // 4. 元组类型元素
    if (node.elementTypes) {
        for (const t of node.elementTypes) {
            traverseTypeNode(t, record, depth + 1);
        }
    }

    // 5. 类型断言 (as X)
    if (node.typeAnnotation) {
        traverseTypeNode(node.typeAnnotation, record, depth + 1);
    }

    // 6. 映射类型
    if (node.typeParameter) {
        traverseTypeNode(node.typeParameter, record, depth + 1);
    }
    if (node.templateLiteral) {
        traverseTypeNode(node.templateLiteral, record, depth + 1);
    }

    // 7. 条件类型
    if (node.checkType) {
        traverseTypeNode(node.checkType, record, depth + 1);
    }
    if (node.extendsType) {
        traverseTypeNode(node.extendsType, record, depth + 1);
    }
    if (node.trueType) {
        traverseTypeNode(node.trueType, record, depth + 1);
    }
    if (node.falseType) {
        traverseTypeNode(node.falseType, record, depth + 1);
    }

    // 8. 推断类型
    if (node.typeParameter?.name) {
        traverseTypeNode(node.typeParameter, record, depth + 1);
    }

    // 9. 索引访问类型
    if (node.indexType) {
        traverseTypeNode(node.indexType, record, depth + 1);
    }
    if (node.objectType) {
        traverseTypeNode(node.objectType, record, depth + 1);
    }

    // 10. 函数类型参数与返回
    if (node.params) {
        for (const p of node.params) {
            traverseTypeNode(p, record, depth + 1);
        }
    }
    if (node.returnType) {
        traverseTypeNode(node.returnType, record, depth + 1);
    }
    if (node.typeAnnotation) {
        traverseTypeNode(node.typeAnnotation, record, depth + 1);
    }

    // 11. 字面量类型
    if (node.literal) {
        traverseTypeNode(node.literal, record, depth + 1);
    }

    // 12. QualifiedName (A.B.C)
    if (node.left) {
        traverseTypeNode(node.left, record, depth + 1);
    }
    if (node.right) {
        traverseTypeNode(node.right, record, depth + 1);
    }

    // 13. ImportType
    if (node.argument) {
        traverseTypeNode(node.argument, record, depth + 1);
    }
    if (node.qualifier) {
        traverseTypeNode(node.qualifier, record, depth + 1);
    }

    // 14. Optional/Rest 内部类型
    if (node.typeAnnotation) {
        traverseTypeNode(node.typeAnnotation, record, depth + 1);
    }
}

// ==================== 类型计数更新 ====================

/**
 * 更新当前作用域的类型计数
 */
export function updateTypeCount(record: any, typeName: string) {
    if (record) {
        record.types[typeName] = (record.types[typeName] || 0) + 1;
    }
}

// ==================== 导入处理 ====================

/**
 * 处理 ImportDeclaration 节点
 */
export function handleImportDeclaration(path: any, data: AST) {
    const source = path.node.source.value;
    const linenum = path.node.loc?.start.line || 0;
    const items = path.node.specifiers.map((spec: any) => {
        let kind = 'valuable';
        if (spec.importKind === 'type' || path.node.importKind === 'type') kind = 'type';
        return { name: spec.local.name, kind };
    });

    const isExist = data.imports.find((item: any) => item.name === source);
    const spend: TimeSpend = { act: 0, wct: 0, wait: 0 };

    if (isExist) {
        isExist.things?.push(...items);
    } else {
        data.imports.push({
            name: source,
            things: items,
            linenum,
            importStatus: 'static',
            spend
        });
    }
}

/**
 * 处理动态 import 调用
 */
export function handleDynamicImport(node: any, data: AST) {
    if (node.callee?.type === 'Import') {
        const source = node.arguments[0].value;
        const linenum = node.loc?.start.line || 0;
        const isExist = data.imports.find((item: any) => item.name === source);
        if (!isExist) {
            data.imports.push({
                name: source,
                linenum,
                importStatus: 'dynamic',
                spend: { act: 0, wct: 0, wait: 0 }
            });
        }
    }
}

// ==================== 类型分类判断 ====================

/**
 * 判断节点分类 (obj 或 inst)
 */
export function categorizeNode(node: any): 'obj' | 'inst' {
    if (node.type === 'NewExpression') return 'inst';
    if (node.type === 'TSAsExpression') return 'inst';
    if (node.type === 'TSTypeAssertion') return 'inst';
    if (node.type === 'TSNonNullExpression') return 'inst';
    if (node.type === 'TSSatisfiesExpression') return 'inst';
    if (node.type === 'CallExpression' && node.typeParameters) return 'inst';
    return 'obj';
}

// ==================== 导出工具对象 ====================

export default {
    shouldTrack,
    createScopeRecord,
    analyzeConditions,
    extractTypes,
    analyzeTypeDepth,
    traverseTypeNode,
    updateTypeCount,
    handleImportDeclaration,
    handleDynamicImport,
    categorizeNode
};
