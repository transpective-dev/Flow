/**
 * Utility helper functions for AST analysis
 * Common functions used across multiple visitors
 */

/**
 * Safely split code into lines, handling different line endings
 */
export function getSafeLines(code: string): string[] {
    if (!code) return [];
    return code.split(/\r?\n/);
}

/**
 * Get line content safely with bounds checking
 */
export function getLineContent(lines: string[], lineNum: number): string {
    const index = lineNum - 1; // AST lines are 1-based
    if (index < 0 || index >= lines.length) return "";
    return lines[index]?.trim() || "";
}

/**
 * Check if a node should be tracked for object/dictionary analysis
 * Filters out arrays, sets, maps, and simple type aliases
 */
export function shouldTrackNode(node: any): boolean {
    const type = node.type;
    
    // Always track these
    if (['ObjectExpression', 'TSInterfaceDeclaration', 'TSMappedType'].includes(type)) {
        return true;
    }
    
    // Track complex type structures
    if (['TSIntersectionType', 'TSUnionType'].includes(type)) {
        return true;
    }
    
    // Type alias - filter pure union types
    if (type === 'TSTypeAliasDeclaration') {
        const inner = node.typeAnnotation?.type;
        if (inner === 'TSUnionType') {
            const hasObject = node.typeAnnotation.types?.some(
                (t: any) => t.type === 'TSTypeLiteral'
            );
            return hasObject;
        }
        return true;
    }
    
    // Type reference - only track with generics
    if (type === 'TSTypeReference') {
        return !!node.typeParameters;
    }
    
    // New expression - exclude collection types
    if (type === 'NewExpression') {
        const calleeName = node.callee?.name;
        const excludeList = ['Array', 'Set', 'Map', 'WeakMap', 'WeakSet', 'Promise'];
        return !(calleeName && excludeList.includes(calleeName));
    }
    
    return false;
}

/**
 * Analyze node conditions for performance metrics
 */
export function analyzeNodeConditions(node: any): Record<string, any> {
    const conditions: Record<string, any> = {};
    
    if (node.type === 'ObjectExpression') {
        const props = node.properties || [];
        conditions.propCount = props.length;
        
        const hasNested = props.some(
            (p: any) => p.value?.type === 'ObjectExpression'
        );
        if (hasNested) conditions.nestedLevel = 'deep';
        if (props.length > 5) conditions.isLargeDict = true;
    }
    
    if (node.type === 'TSIntersectionType') {
        conditions.isIntersection = true;
        conditions.mergeCost = node.types?.length || 0;
    }
    
    if (node.type === 'TSUnionType') {
        conditions.isUnion = true;
        conditions.branchCount = node.types?.length || 0;
        if ((node.types?.length || 0) > 3) conditions.checkPressure = 'high';
    }
    
    if (node.typeParameters) {
        conditions.isGeneric = true;
        conditions.paramCount = node.typeParameters.params?.length || 0;
    }
    
    if (node.type === 'TSMappedType') {
        conditions.isMapped = true;
        conditions.complexity = 'high';
    }
    
    return conditions;
}

/**
 * Determine the context of a type usage
 */
export function getTypeContext(path: any): string {
    const parent = path.parent;
    if (!parent) return 'unknown';
    
    if (parent.type === 'TSAsExpression') return 'assertion';
    if (parent.type === 'TSArrayType') return 'array_element';
    if (parent.typeAnnotation === path.node) return 'annotation';
    if (parent.constraint === path.node) return 'constraint';
    if (parent.type === 'TSTypeParameterInstantiation') return 'generic_param';
    
    return 'other';
}

/**
 * Calculate severity level for type usage
 */
export function calculateTypeSeverity(typeName: string, context: string): string {
    if (['any', 'unknown'].includes(typeName)) {
        if (context === 'assertion') return 'high';
        if (context === 'annotation') return 'medium';
        return 'low';
    }
    return 'info';
}

/**
 * Debug line count discrepancy between code and AST
 */
export function debugLineDiscrepancy(code: string, ast: any): void {
    const splitLines = code.split(/\r?\n/);
    const astMaxLine = ast.loc?.end?.line || 0;
    const newlineCount = (code.match(/\r?\n/g) || []).length;

    console.group('🔍 Line Diagnostics');
    console.log('Code Length:', code.length);
    console.log('Split Lines:', splitLines.length);
    console.log('AST Max Line:', astMaxLine);
    console.log('Newline Count:', newlineCount);
    
    if (splitLines.length < astMaxLine - 5) {
        console.error('❌ CRITICAL: Code content mismatch!');
    }
    console.groupEnd();
}