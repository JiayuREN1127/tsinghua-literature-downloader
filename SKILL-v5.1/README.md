# 运行前准备

v5.1.0 使用 Chrome 已授权的清华馆藏访问会话。需要 Node.js 22+、Python 3 和 PyMuPDF。先在 Chrome 登录清华图书馆并启用远程调试。代理仅监听本机 `127.0.0.1:3456`。已有 v5.1 代理时直接复用。旧代理需要由启动者停止，旧版退出可能会关闭它创建的标签页。

```bash
node start.js
```

# 批量下载

将文献整理成 JSON 数组。每项必填唯一字符串 `id`、`doi` 和完整 `title`。提供 `year` 可过滤明确不覆盖的年份。尽量填写第一作者姓氏 `author` 和期刊 `journal`，用于身份核验和选择历史成功入口。`path` 仅限 PDF 文件名，默认使用编号。ScienceDirect 可以提供已核实的 `pii`。

```json
[
  {"id":"P01","title":"Ethos at stake: Performance management and academic work in universities","doi":"10.1177/0018726715596802","year":2016,"author":"Kallio","journal":"Human Relations","path":"Kallio-2016.pdf"}
]
```

```bash
node scripts/download-queue.mjs --manifest papers.json --out run-001 --parallel 10
```

输出目录必须尚不存在。并发范围为 1 至 20，默认 10。若 Chrome 下载目录不同，传入 `--download-dir`。Python 解释器可通过环境变量 `PYTHON` 指定。运行期间避免同时手动下载不相关的 PDF。

# 执行规则

- 按 DOI 查询清华 Alma，读取服务名和覆盖年份。候选入口先看馆藏，再核对实际落地页。多个库指向同一平台时，优先尝试尚未用过的平台。
- 默认并行预热当前选中的全部平台。每库一篇，先确认权限，再下载首篇并检查页数、题名和 DOI。首篇合格后才进入该库批量阶段。后续新增平台也必须通过相同检查。
- 各库独立放行。Alma 认证跳转串行，文章并行加载。原生下载逐篇进行，SAGE 和 EBSCO 直取最多并发 3 篇。单篇累计自动工作预算 120 秒。馆藏查询最多 20 秒，单次打开最多 60 秒，传输最多 45 秒，排队和人工等待不计时。同一平台连续两次出现相同技术错误时，本轮暂停该平台，改试其他馆藏。登录及人机验证由用户完成。
- 成功文章页在核验后关闭。错误跳转和普通超时页记录原因后回收，每库保留一个待验证页。每轮最多使用 15 个任务标签页，用户原有页面不受影响。代理退出或空闲不会清理页面。
- 自动队列识别 EBSCO、ProQuest、SAGE 中国平台、Wiley、Springer、Taylor & Francis、Nature、ScienceDirect、Oxford Academic 和 JSTOR。未识别的馆藏、无 DOI 的文献及其他平台由 agent 按 [SKILL.md](SKILL.md) 核查。具体入口以实际授权为准。

- JSTOR 导航前建立下载快照，按 Chrome 下载事件和文件完成情况归档。仅在出现条款按钮且未开始传输时点击一次。
- 本地历史保存在 `~/.local/state/tsinghua-literature-downloader/routes.json`。仅按 DOI 前缀、期刊和平台汇总耗时、成功次数及时间。90 天内的记录只影响已确认候选入口的排序。

# 结果与重试

`results.json` 保存每篇的尝试记录和耗时（毫秒）。`download-log.tsv` 是逐篇核验结果。返回码 0 表示全部核验通过，2 表示仍有未完成项或需核验文件，1 表示运行错误。

已有 PDF 但无法确认题名或 DOI 的条目标为 `review_required`。缺少 DOI 时可用完整标题、作者和年份核对。扫描件在本机有 Tesseract 时尝试首页 OCR。明确冲突和损坏的文件移入 `review/`，再尝试其他入口。尚无文件的未完成项写入 `retry.json`。登录完成或解决访问问题后，可在新目录运行下列命令。已核验文献不会进入重试清单。

```bash
node scripts/download-queue.mjs --manifest run-001/retry.json --out run-002
```

# 本地验证

```bash
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
```

模拟测试不代表各平台均已在线验证。实际验证范围见 [lessons.md](lessons.md)。
