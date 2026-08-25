# 特供版后台

这是图鉴的本地单用户管理后台，负责分类编排、审查报告和课程要求的系统规格展示。
原站仍可作为纯静态站运行；只有需要后台配置时才启动本服务。

## 启动

要求 Node.js 22 或更高版本，无需安装依赖。

```bash
cd /mnt/z/cp-catalog
node special-edition/server.mjs
```

- 图鉴：<http://127.0.0.1:8780/>
- 后台：<http://127.0.0.1:8780/admin/>

数据库首次启动时自动创建于 `special-edition/data/admin.db`，不会进入 Git。
商品图片继续读取同级目录 `/mnt/z/cp-catalog-resources/`。

## 限制

服务默认仅监听 `127.0.0.1`，因此不包含用户账号和登录模块。若部署到公网，必须先在反向代理层增加身份认证、HTTPS、访问日志和数据库备份。

