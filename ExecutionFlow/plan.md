[INTENT]: {

    PROBLEM: trace_parser.mts 目前只提取了 `checkSourceFile` 事件的 `file + duration`。
             TSCData 接口中定义的 `total.att/wcl/wait`、`linePerSeconds`、`resolution.Events`、
             `instDiagnostics`、`objectDiagnostics`、`summary`、`verdict` 大部分为空。
             需要从 trace.json 里提取更多事件类型，组装成完整的 per-file 诊断集。
    EXPECT:  trace_parser 返回一份 per-file 的诊断映射表（Map<fileName, TraceDigest>）。
             assign.ts 在 `case 'tsc':` 中接收后，遍历 main/childs 匹配文件名，
             将 TraceDigest 数据 + child 上已有的 AST 数据(diagnos.inst, diagnos.obj)
             合并计算后赋值到 child.diagnostics.tsc 的每个字段。

}

[FIELD_CLASSIFICATION]: {

    以下是 TSCData 每个字段的数据来源分类：

    | TSCData 字段                     | 数据来源          | 说明 |
    |---|---|---|
    | total.att                        | trace.json        | checkSourceFile 的 duration |
    | total.wcl                        | trace.json        | 4 个 phase duration 之和 |
    | total.wait                       | 计算 (assign)     | totalDuration − checkDuration |
    | linePerSeconds                   | 计算 (assign)     | child.lines / (att / 1000) |
    | resolution.Events.inst           | trace.json        | structuredTypeRelatedTo 事件计数 |
    | resolution.Events.obj            | AST (diagnos.obj) | diagnos.obj[].length |
    | resolution.Events.total          | 计算 (assign)     | inst + obj |
    | resolution.union.max             | types.json        | 最大 union 成员数 |
    | resolution.union.avg             | types.json        | union 平均宽度 |
    | resolution.union.aboveAvg        | types.json        | 超过平均的 union 列表 |
    | instDiagnostics.upperEchelon     | AST (diagnos.inst)| 映射转换 (assign) |
    | objectDiagnostics.upperEchelon   | AST (diagnos.obj) | 映射转换 (assign) |
    | summary.totalSpend               | 计算 (assign)     | att 按比例分配 |
    | verdict.*                        | 计算 (assign)     | 阈值规则判定 |

    结论: TraceDigest 需要携带:
    - 4 个 duration 字段 (check/parse/bind/emit)
    - traceInstantiations (structuredTypeRelatedTo 事件计数)
    - unions[] (从 types.json 解析的 union 成员信息)

}

[PLAN]: {

    phase1. 定义接口 + 建立返回通道
    |
    phase2. 扩展 trace_parser 提取逻辑 + 导出 debug 文件验证
    |
    phase3. 在 assign.ts 中接收并赋值到 child/main

}

[DETAIL]: {

    [PHASE1]: 定义接口 + 建立返回通道
    {
        TODO:
            1. 在 interface.ts 中新增一个轻量接口 `TraceDigest`，用于保存从 trace.json
               中提取出的 per-file 基础时间信息：
               ```ts
               export interface TraceDigest {
                   file: string;           // 文件名 (已 trim)
                   checkDuration: number;   // checkSourceFile 总时间 (ms)
                   parseDuration: number;   // parseSourceFile 总时间 (ms)
                   bindDuration: number;    // bindSourceFile 总时间 (ms)
                   emitDuration: number;    // emitSourceFile 总时间 (ms)
                   totalDuration: number;   // 上面四者之和 (ms)
               }
               ```
            2. 修改 trace_parser.mts 的 parseTrace 返回类型:
               - 当前返回: `any[]` (只含 file + duration)
               - 改为返回: `TraceDigest[]`
            3. 确认 assign.ts 中调用 parseTrace 的地方能接收新的返回类型

        USE:
            - 在 interface.ts 追加 TraceDigest 接口定义
            - 修改 trace_parser.mts 的导入和 parseTrace 的返回签名
            - 不修改内部逻辑，只改签名和 return type

        EXPECT:
            编译通过，trace_parser 返回类型从 any[] 变为 TraceDigest[]。
            实际内容暂时不变（phase2 才改），但通道和类型已就绪。
    }

    [PHASE2]: 扩展 trace_parser 提取逻辑 + debug 验证
    {
        TODO:
            1. 在 trace_parser.mts 的事件循环中，除了 `checkSourceFile` 之外，
               额外捕获以下事件名:
               - `parseSourceFile`  → 解析耗时
               - `bindSourceFile`   → 绑定耗时
               - `emitSourceFile`   → 输出耗时
               - `structuredTypeRelatedTo` → 计数 traceInstantiations
               每种事件同样支持 B/E (begin/end) 和 X (complete) 两种格式。

            2. 解析 types.json (同目录下的伴随文件):
               - 遍历 types 数组
               - 过滤 unionTypes，提取成员数量
               - 按文件关联到对应的 TraceDigest.unions[]

            3. 用一个 `Map<string, TraceDigest>` 来按文件名聚合:
               ```ts
               const digestMap = new Map<string, TraceDigest>();
               ```
               遍历 events 时，根据 event.name 决定写入 TraceDigest 的哪个字段。

            3. 遍历结束后计算 totalDuration = check + parse + bind + emit。

            4. 在 toolbox 中新建辅助函数 `dumpDebugJSON(fileName, data)`:
               - 将 data 写入到 `.flow/debug/` 文件夹下
               - 用于审查提取结果的准确性

            5. 调用 dumpDebugJSON 导出 digestMap 内容到
               `.flow/debug/trace_digest_debug.json`

            6. 将 parseTrace 的 return 改为 `Array.from(digestMap.values())`

        USE:
            - 修改 trace_parser.mts 的 for 循环逻辑
            - 在 toolbox/converter.ts 中追加 dumpDebugJSON 函数
            - 使用 writeFileSync + mkdirSync 写入 debug 文件

        EXPECT:
            运行构建后，`.flow/debug/trace_digest_debug.json` 中能看到
            每一个被 TSC 处理过的文件，及其 check/parse/bind/emit 四类耗时。
            此文件用于人工验证数据是否合理后再进入 phase3。
    }

    [PHASE3]: 在 assign.ts 接收 + 赋值到 child/main
    {
        TODO:
            1. 修改 assign.ts 的 `case 'tsc':` 分支。当前它接收 payloads (数组)，
               遍历匹配 main/childs 的 fileName 后只写入 `tsc.total.att`。

            2. 改为接收 `TraceDigest[]`，匹配到对应 child/main 后：
               a. 赋值基础时间字段:
                  - tsc.total.att  = checkDuration + 'ms'
                  - tsc.total.wcl  = totalDuration + 'ms'
                  - tsc.total.wait = (totalDuration - checkDuration) + 'ms'
               b. 利用 child 上已有的 AST 数据 (child.diagnos.inst, child.diagnos.obj)
                  计算并赋值:
                  - tsc.linePerSeconds = child.lines / (checkDuration / 1000)
                  - tsc.resolution.Events = { total, inst, obj }  (从 diagnos 数组长度)
                  - tsc.instDiagnostics.upperEchelon  (通过 mapToUpperEchelon 映射 diagnos.inst)
                  - tsc.objectDiagnostics.upperEchelon (通过 mapToUpperEchelon 映射 diagnos.obj)
                  - tsc.summary.totalSpend = 按比例分配 check duration
                  - tsc.verdict = 基于阈值的规则判定

            3. 将 mapToUpperEchelon 和 verdict 判定逻辑作为独立函数放在
               toolbox/converter.ts 或者新建 toolbox/diagnostics.ts 中，保持 assign.ts 干净。

        USE:
            - 修改 assign.ts case 'tsc' 的遍历逻辑
            - 在 toolbox 中新建 diagnostics.ts 包含:
              - mapToUpperEchelon(scopes[]) → UpperEchelonItem[]
              - computeVerdict(linePerSeconds, instCount, anyCount) → verdict
              - computeSummary(attMs, instCount, objCount) → totalSpend
            - assign.ts 导入并调用这些函数

        EXPECT:
            最终 flow-report-xxx.json 中每个 child 和 main 的 diagnostics.tsc
            包含完整的、由真实 trace 数据驱动的诊断信息。
    }

}

[TERMINAL_POLICY]:
默认允许除 rm 以外的所有 debug 用指令（如 cat, ls, type, dir, node 等），
无需请求许可。
