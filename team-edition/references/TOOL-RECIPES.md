# 常用配方：Playwright MCP 0.0.85 默认 25 工具

在 DSH `0.2.2-rc.5` 中，工具名通常带有 `mcp__playwright_me__`（扩展接管）或 `mcp__intranet-edge__`（隔离 Edge）前缀。参数以当前会话实际 `tools/list` schema 为准；下文的 `e12`、`f1e9`、`index: 0` 均为占位符，使用前必须替换为现场观测值。

## 1. 找正确标签页
- `browser_tabs`: `{"action":"list"}` → 按最新索引 `{"action":"select","index":0}` → `browser_snapshot`: `{}`。
- 选择后核对 URL/标题/环境，避免误选新空白页或扩展状态页；不以页面标题相同认定页面相同。

## 2. 大页面用局部查找
- `browser_find`: `{"text":"搜索","maxResults":5}`（检索最新可访问性快照；`text`/`regex` 二选一，`maxResults` 为正整数）。重名时看祖先路径，不能盲选第一项。
- `browser_snapshot`: `{"target":"e12"}` 观察局部区域；`{"depth":3}` 粗看结构，可能隐藏深层内容，不能据此断言控件不存在。

## 3. 输入、查询、核对
- `browser_type`: `{"target":"e12","text":"示例查询值","submit":false}`（默认替换整段内容；仅当页面依赖键盘事件且普通填入无效时才设 `slowly:true`）。
- 核对框内新值后再 `browser_click`: `{"target":"e18","element":"搜索按钮"}`。
- 先定义业务预期，再观察返回快照；表格出现或 HTTP 200 不代表筛选条件生效。

## 4. 批量填表（仅限稳定且独立字段）
- `browser_fill_form`:
  ```json
  {"fields":[{"target":"e12","name":"编号","type":"textbox","value":"示例值"},{"target":"e13","name":"复选框","type":"checkbox","value":"true"}]}
  ```
- `value` 均为字符串（checkbox 用 `"true"`/`"false"`）。联动字段逐个填写并观察，避免前置交互使后续 `target` 失效。

## 5. 原生下拉与自绘下拉
- 原生 `<select>`: `browser_select_option` `{"target":"e20","values":["observed-option-value"]}`。
- 自绘下拉（Element Plus / React / Vue）：`click` 展开 → `browser_find` 选项 → `click` 选项 `target` → 核对已选文本。ARIA `role="combobox"` 不等于原生 `<select>`。

## 6. 等待（不能代替业务检查）
- `browser_wait_for`: `{"text":"已观察到的完成文案","time":10}` 或 `{"textGone":"加载中","time":10}`。
- `time` 上限 30 秒。勿同传 `text` 与 `textGone` 表示“同时满足”（内部为 `Promise.race`，先成立一个即返回）；“加载中”本就不存在时 `textGone` 会立即返回。

## 7. iframe 逐层处理
- 先从 `browser_snapshot` 查看 iframe 子树与 `f` 前缀 `target`（如 `f1e9`）直接操作；勿把父页无正文判为空白页，勿将 iframe `src` 另开标签页当等价测试。
- 仅在已获准且审阅短代码后，可用 `browser_evaluate` 读取只读元数据或 `browser_run_code_unsafe` 列出 `page.frames()`。

## 8. 截图与轻量诊断
- `browser_take_screenshot`: `{"scale":"css","filename":"evidence/case-01.png","fullPage":false}`（`scale` 在 schema 中必填；传入 `target` 时不能与 `fullPage:true` 组合）。
- `browser_console_messages`: `{"level":"error","all":false}`（`level` 必填）。
- `browser_network_requests`: `{"static":false,"all":false}`（`static` 必填；返回 1 起始请求索引，与标签页索引无关）。仅在排障需要且获准时读取 `browser_network_request` 的 `response-body`，不采集完整 headers/Cookie/Token。

## 9. 弹窗与下载
- 原生 `alert`/`confirm`/`prompt` 用 `browser_handle_dialog`；页面 DOM 弹窗按快照按钮操作。不得对所有确认弹窗默认 `accept:true`。
- 导出/下载前先获用户批准并核对实际下载事件或文件位置；点击导出按钮成功不等于文件已正确生成。
