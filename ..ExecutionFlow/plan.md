# SourceMap & Bundle Migration Plan

## 1. SourceMap 获取方式

- **原理**: 劫持（Proxy/Wrap）Vite Config 中的各个 Plugin 的 `transform` 钩子。
- **具体实现**:
  - 在 `configResolved` 阶段，遍历 `config.plugins`。
  - 将每个具有 `transform` 函数的插件的 `transform` 重新包装。
  - 在包装函数中，执行原 `transform` 拿到 `result`。
  - 如果 `result` 是个对象并且包含 `result.map`，说明这个插件生成了 SourceMap。
  - 将 `map` 转换成字符串计算其字节大小 (`Buffer.byteLength`)。
  - 这种方式能精准监控到**每一个插件**在**每一个文件**上消耗的 SourceMap 序列化时间和体积。

## 2. 将 `resolveEntryOwner` 移动到 `generateBundle` 的分析

- **动机**: 之前 `transform` 阶段单个寻找容易漏掉依赖关系，且 `getModuleInfo` 可能在某些阶段信息不全。在 `generateBundle` 阶段，所有的 chunk 和依赖关系都已经明确，此时追溯更完整。
- **优势**:
  - 稳定性高: Rollup 此时已经构建好了完整的 module graph。
  - 获取更全: 可以直接从 `bundle` 中的 `chunk.moduleIds` 逆向找到所有涉及的文件并准确归类到 Entry。
- **如何在 `generateBundle` 阶段处理**:
  - 遍历 `options.input` 确定真实的 entries。
  - 遍历 `bundle` 对象中的各个 `chunk`。
  - `chunk.isEntry` 可以明确哪些是入口点。
  - `chunk.moduleIds` 包含了这个 chunk 打包进的所有文件。
  - 我们只需要将 `chunk.moduleIds` 映射回当前打包的 Entry，就能一口气完成归属！
