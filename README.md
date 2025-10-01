## backpack-api

一个用于连接 Backpack Exchange 的 Node.js REST 客户端，支持现货与永续的常用接口，并内置 ED25519 请求签名。

### 安装

```bash
npm install backpack-api
```

### 快速开始

```js
const { BackpackRestClient } = require('backpack-api');

const client = new BackpackRestClient(
  process.env.BACKPACK_API_KEY,     // 可留空（将从 secret 推导）
  process.env.BACKPACK_API_SECRET,  // Base64: 32字节 seed 或 64字节 secretKey
  {
    // 可选：axios 配置（如代理/超时等）
    config: {
      proxy: { protocol: 'http', host: '127.0.0.1', port: 7890 }
    },
    // 可选：签名窗口，默认 5000ms
    window: 5000,
  }
);

(async () => {
  // 获取余额（私有）
  const balances = await client.getBalances();
  console.log(balances);

  // 市场行情（公共）
  const ticker = await client.getTicker('SOL_USDC');
  console.log(ticker);
})();
```

### 密钥格式说明（重要）
- 公钥 `BACKPACK_API_KEY`：Base64 的 32 字节 ED25519 verifying key。
- 私钥 `BACKPACK_API_SECRET`：支持以下任意一种 Base64 形式：
  - 32 字节 seed（推荐）。库会自动派生 64 字节 secretKey，且在缺省公钥时自动推导 `BACKPACK_API_KEY`。
  - 64 字节 secretKey。缺省公钥时同样会自动推导。
- 注意：必须是 Base64，不是 base58/hex/PEM；不要包含多余空白或换行。

### 已封装的常用方法
- 公共数据：`getMarkets`、`getMarket`、`getTicker`、`getTickers`、`getDepth`、`getKlines`、`getRecentTrades`
- 私有数据：`getAccount`、`getBalances`、`getOpenOrders`、`getOrder`、`getFillHistory`、`getOpenPositions`
- 交易：`placeOrder`、`placeOrders`、`cancelOrder`、`cancelOpenOrders`

方法均根据官方 OpenAPI 中的 Instruction 与路径实现签名：以 `instruction=<...>` 开头，附加排序后的参数与 `timestamp`、`window`，再用 ED25519 私钥签名并以 Base64 放入 `X-SIGNATURE`，其他头为 `X-API-KEY`、`X-TIMESTAMP`、`X-WINDOW`。

### 参考
- Backpack 官方文档：`https://docs.backpack.exchange/`


