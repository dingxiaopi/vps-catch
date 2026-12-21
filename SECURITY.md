# 安全说明

请不要在公开 issue 里描述安全漏洞。

在仓库的 [Security 页面](https://github.com/dingxiaopi/vps-catch/security) 查看是否提供“Report a vulnerability”私下提交入口。没有这个入口时，请开一个 issue，只写“有安全问题需要私下沟通”，不要附细节。

报告里请写明受影响的版本、复现步骤和可能的影响。只修复最新版本。

## 部署时请注意

- `ADMIN_PASSWORD` 和 `IMPORT_TOKEN` 要用两个不同的随机值，并通过 `wrangler secret put` 设置，不要写进 `wrangler.jsonc`。
- 不要提交 `.dev.vars`、`.collector/`、`.wrangler/` 和数据库文件。
- 怀疑密钥泄露时，立即重新设置。改了 `ADMIN_PASSWORD`，已登录的会话会全部失效。

---

Please do not disclose vulnerabilities in public issues. Use the private report option on the Security page if it is available; otherwise open an issue asking for a private channel, without details. Only the latest version is supported.
