# [INTENT]: {

    PROBLEM:
    1. 用户怀疑 TSC 升级导致 `types.json` 里 Union Flag 消失，或架构变化导致识别不出 Union。
    2. `inst` diagnostics 直接丢失，无输出。
    3. `inst` 和 `obj` 抓取数据极其不稳定。

    EXPECT:
    不修改代码，只生成深度检查与病因分析计划书，供用户过目。

}

# [PLAN]: {

    phase1. TSC 核心数据格式 (types.json) 的重新确证与澄清
    |
    phase2. `ast_generate.ts` 的结构性缺陷诊断与不稳定根源挖掘
    |
    phase3. 针对前两项的修复提案 (The Cure)

}

# [DETAIL]: {

    [PHASE1_TSC_TRACE_EVIDENCE]: {
        TODO: 查证 TS 5.x 的 `types.json` 真实结构
        REPORT:
        我通过手动执行 `tsc test.ts --generateTrace .flow/debug_trace` 并在后台拿到了最新的 `types.json`（体积高达 12MB 的全量 TS 内置表）。
        我们来看第 23 行（Boolean 联合类型）和第 31 行的真实数据：
        `{"id":23,"intrinsicName":"boolean","recursionId":22,"unionTypes":[20,22],"flags":["Boolean","BooleanLike","PossiblyFalsy","Union"]}`
        `{"id":31,"recursionId":30,"unionTypes":[16,17],"flags":["Union"]}`

        **结论（非常凶险）**：
        1. **`flags: ["Union"]` 并没有消失！** 它依然存在于 TS 5+ 版本中。
        2. **真正的坑在于 `firstDeclaration` 严重缺失**。你可以看到上面这几个标准的、由用户组合或系统推导出来的联合类型，**它们根本没有包含物理文件路径的 `firstDeclaration` 属性！**

        **导致结果**：我们在 `trace_parser.mts` 里的 159 行代码：`if (typeof t.firstDeclaration?.path === 'string')` 直接过滤掉了 90% 的联合类型。因为大多数复杂的 Union 类型是在内存里动态计算出来的（临时幽灵节点），TS 并没有给它们分配一个基于文件的声明路径。所以你的 `unions` 检测等于被“物理路径”这个条件阉割了。
    }

    [PHASE2_AST_GENERATE_BUG]: {
        TODO: 查证 `inst` 和 `obj` 的收集丢失和数据错乱之谜
        REPORT:
        我直接阅读了 `e:\WSL-Kali\LSFP\Just play\Flow\src\inspector\ast_generate.ts`，发现了 Babel Traverse 遍历逻辑中的**核心级毁灭性 BUG**。

        原逻辑中，你设置了一个全局指针 `let currentScope: any = null;`。
        当进入 `ClassDeclaration/Interface`（代表 obj）或者 `TypeReference`（代表 inst）时，你创建了一个 `scope`，并让 `currentScope = scope`。

        **但是 AST 是一个倒树形的、可能产生无限嵌套的存在！**
        假设你有这段代码：
        ```typescript
        interface A {            // 进入 => currentScope 变成 obj[0]
            val: Array<string>   // 进入 => currentScope 被强行覆盖，变成 inst[0]
                                 // "string" 关键字被识别，计入 currentScope (也就是 inst[0])
        }                        // Array<string> 退出 => currentScope 被置设为 null！
                                 // 然后 interface A 退出 => currentScope 又被设为 null。
        ```
        **导致结果**：
        1. **同级与父子级踩踏**：因为只有一个 `currentScope`，当 AST 解析走入嵌套的类型声明或调用时，内部的 scope 对象会瞬间覆盖外部的 Scope 身份。
        2. **状态丢失（空弹壳）**：最要命的是 `exit() { currentScope = null; }`。一旦处于被嵌套的深层子节点退出，它就急不可耐地把全局 `currentScope` 给清空了！而此时外层父节点实际上还没扫描完！这直接导致后续扫描到的 `If/Switch/String/Boolean` 根本找不到宿主，直接变成野指针数据被抛弃。
        3. **为什么 `inst` 全面缺失？** 因为对于 `TSEstree` 和 `@babel/parser`，很多被推测为 inst 的节点如果并没有 `typeParameters` 属性（比如一个简单的 `TSMappedType` 或调用），你的 `enter` 第一行判断直接 `return` 掉了。
    }

    [PHASE3_THE_CURE_PROPOSAL]: {
        TODO: 如何解决这些痛点？
        USE:
        1. 对于 `types.json` 幽灵联合类型丢失问题：
           这很难用纯正则解决。如果我们想要捞回它们，我们需要在解析 `types.json` 时，不仅看自身的 `firstDeclaration`，还要顺着类型自增 ID 往前（或往后关联），尝试把孤儿 Union 归结到引起它的调用类所在的那个物理文件上。（这是一个高度复杂的工程修补）
        2. 对于 `ast_generate.ts` 的 Scope 踩踏灾难：
           必须把全局 `let currentScope` **转化为堆栈结构 (Stack)**！
           `const scopeStack: any[] = [];`
           每次 `enter`，新建并推入：`scopeStack.push(scope)`。
           那些关键字收集器只认栈顶：`const current = scopeStack[scopeStack.length - 1]`。
           每次 `exit`，弹出：`scopeStack.pop()`。
           只有把扁平的单一指针改成进出堆栈式结构，才能在分析无限嵌套的神奇 TS 代码时保持数据不丢。
    }

}
