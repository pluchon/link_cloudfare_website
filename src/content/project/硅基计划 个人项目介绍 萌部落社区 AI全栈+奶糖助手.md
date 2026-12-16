# 硅基计划 个人项目介绍 萌部落社区 AI全栈+奶糖助手

> 日漫萌系、水色主题的多用户社区。6 个 Java 微服务加 1 个 Python AI 服务，发帖、私信、签到升级之外，主页右下角还住着一只会陪你聊天的猫娘「奶糖」

***

![萌部落：分享热爱，收集日常](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_picture/meng_center/cover-535x330-20261101.webp)

***

> tags: [Spring Boot, Spring Cloud Alibaba, Nacos, MyBatis-Plus, Redis, RabbitMQ, Elasticsearch, XXL-JOB, Python, FastAPI, LangGraph, AI 应用, Vue 3, 前端]

> date: 2026-11-10

> github: https://github.com/pluchon/meng_center

> bilibili: https://www.bilibili.com/video/BV1GGng6qE26/

这是一个日漫萌系、水色主题的多用户社区。在这里可以发帖、评论、发私信、签到升级，主页右下角还住着一只会陪你聊天的猫娘「奶糖」。

后端由 6 个 Java 微服务和 1 个 Python AI 服务组成，前端用 Vue 3。这是个兴趣项目，也用来练手微服务架构：服务按业务域拆分，同步调用只保留几条固定的只读路径，跨服务的联动全部走事件消息。

![主页](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/home.webp)

演示视频：[meng_center_demo.mp4](https://github.com/pluchon/meng_center/blob/main/meng_center_demo.mp4)（92 秒，从注册审核一路演示到服务架构与事件流。视频录得比较早，当时三个角色的「萌萌」页面后来合并成了现在的奶糖助手，后续加上的语音和桌宠也没有收录进去）。

## 功能一览

```mermaid
mindmap
  root((萌部落))
    账号与安全
      邮箱或手机号注册
      滑块验证与验证码
      可选的人工审核
      多设备登录与预设头像
    内容与互动
      Markdown 发帖
      多图上传与封面
      评论、回复与置顶
      多收藏夹与预设封面
    发现与检索
      个性化推荐流
      AI 语义搜索
      相关帖子推荐
    成长与创作
      每日签到与日历
      经验值与等级
      积分记录
      创作数据中心
    消息与通知
      实时私信聊天
      评论与点赞通知
      WebSocket 未读数
    奶糖助手
      看图与日常闲聊
      站内检索与联网搜索
      长期记忆与前情提要
      气泡语音与十段动态桌宠
```

## 奶糖助手

![奶糖助手海报](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/home-comic-assistant.png)

奶糖是站在主页右下角的全身 Q 版猫娘（琪露诺同人二创）。点她就能打开对话框聊天——她有自己独特的说话口吻，能看懂你发的图片，能帮你找站内帖子、读帖子正文、查你自己的发帖和成长数据，遇到站外的事也能联网搜索（有每日次数限制，回复下方会附上网页来源），还会记住你以前聊过的事。

她和用户的关系最高到「朋友」，不会往恋人方向发展。关于关系界限、现实生活优先以及危机干预的规则写在[奶糖助手](https://github.com/pluchon/meng_center/blob/main/docs/meng.md)第 6 节，优先级高于角色设定。

![奶糖对话框](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/naitang.webp)

### 一轮对话是怎么跑的

每一轮对话里，额度扣减、会话加锁、上下文组装和最终落库都由 Java 的 `companion` 服务负责，Python 的 `ai` 服务只管生成内容。生成的结果必须先通过安全与人设检查才会发给前端，因此前端收到的都是审核通过的完整气泡。

```mermaid
flowchart LR
    S([收到用户消息]) --> AG["主 Agent (Qwen)<br/>安全审核 · 调工具 · 查记忆"]
    S --> DR["嘴模型预跑 (DeepSeek)<br/>看图 · 先起草回复"]
    DR --> PJ[预审打分]
    AG --> M{汇合判断}
    PJ --> M
    M -->|触发危机 / 色情 / 越狱| B([安全拦截])
    M -->|纯闲聊且预审通过| E([发出气泡])
    M -->|调了工具或预审未过| R[结合工具结果重新组织回复]
    R --> J{正式打分}
    J -->|通过| E
    J -->|仍不通过| F([发出兜底台词])
```

- **闲聊加速**：闲聊时，主 Agent 和「嘴模型起草 + 预审」同时开跑，两边一汇合就能直接发出；不调工具时首个气泡的 P50 耗时目标在 3 秒以内。
- **断线不断生成**：中途关掉对话框或断开连接不会打断后台生成；生成期间如果又发了新消息，会自动排队，等当前这轮结束后合并成下一轮一起回复。
- **前缀缓存**：主 Agent 固定不变的系统提示词使用了百炼原生的显式缓存断点，缓存的创建量和命中量会分开记录。

### 记忆机制

```mermaid
flowchart LR
    subgraph MEM_ASYNC [轮后异步提炼]
        T([一轮对话结束]) --> X[从用户发言中提炼事实]
        X --> N{和已有记忆冲突？}
        N -->|有冲突| O["旧记忆标为失效<br/>（保留记录，不物理删除）"]
        N -->|无冲突| W[写入新记忆]
        O --> W
        W --> V[生成向量并记录模型版本]
    end

    subgraph MEM_IDLE [空闲压缩]
        I([会话空闲满 30 分钟]) --> C[将较早的对话压缩成前情提要]
    end
```

正在聊天时不改动上下文前缀，这样缓存命中率更高。就算用户主动清空了记忆，后续聊天也能重新开始记；召回记忆时还会区分向量模型的版本。完整规则见 [AI 公共运行时](https://github.com/pluchon/meng_center/blob/main/docs/ai-runtime.md)。

### 气泡语音

![奶糖语音海报](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/home-comic-voice.png)

气泡上带有声波图标和时长，点击后才会播放。语音念的不是死板的书面文字，而是专门改写过的口语稿，配音语气由主 Agent 根据对话场景挑选；气泡里显示的文字则始终是审核通过的原话。

```mermaid
flowchart TD
    A([审核通过的气泡文字]) --> B["规则转换<br/>括号里的动作转成笑声、叹气等标签"]
    B --> C[Qwen 改写成自然口语稿]
    C --> D{代码规则检查<br/>标签 · 长度 · 数字 · 安全红线}
    D -->|未通过| G[退回规则转换版]
    D -->|通过| E[TTS 语音合成]
    D -->|通过| F[审核模型语义复核]
    E & F --> H{汇总复核结果}
    H -->|通过| I([保存音频，随文字气泡一起发出])
    H -->|未通过或超时| G
    G --> I
```

语音合成接的是阿里云百炼的 `Qwen-Audio-3.1-TTS-Flash`，会根据当前聊天的氛围切换不同语气、语速和停顿，听起来尽量像真人在搭话。万一语音一时没合成出来，气泡也会照常把文字发出来，不会卡住整轮聊天。详细规则可以看仓库里的[奶糖助手文档](https://github.com/pluchon/meng_center/blob/main/docs/meng.md)。

### 桌面小宠

![奶糖桌宠动态立绘](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/pet-state-happy.webp?v=20261110-loop)

平时没聊天的时候，奶糖会在右下角自己打发时间——眨眨眼、摇摇尾巴、洗洗脸、伸个懒腰，或者干脆打个盹。一旦开始对话，她就会跟着聊天的节奏切换反应：等回复时托腮思考，说出消息和放语音时跟着开口，聊完还会开心小跳一下；要是 AI 服务暂时掉线，她就垂着耳朵装委屈。

```mermaid
stateDiagram-v2
    direction LR
    state "待机轮播（呼吸 / 摇尾 / 洗脸 / 伸懒腰 / 东张西望 / 打盹）" as Idle
    state "思考（托腮等待首气泡）" as Think
    state "说话（气泡流式弹出 / 播放语音）" as Talk
    state "开心（小跳庆祝）" as Happy
    state "离线（垂耳委屈）" as Offline

    [*] --> Idle
    Idle --> Think: 发送消息等待响应
    Think --> Talk: 收到气泡或播放语音
    Talk --> Happy: 一轮回复顺利完成
    Happy --> Idle: 1.2 秒后恢复待机
    Talk --> Idle: 播放结束
    Idle --> Offline: AI 服务离线或降级
    Offline --> Idle: 服务恢复
```

关掉对话框后，若后台仍在生成回复，右下角的桌宠会继续播放说话动作。每段动态 WebP 首尾同帧无缝循环、脚底位置对齐，切换动作时人物不会跳动；如果系统开启了「减少动态效果」，则固定显示呼吸动图的第一帧静画。

## 社区功能

### 账号与注册审核

注册账号需要先过滑块验证和短信/邮箱验证码，默认注册完就能直接登录；如果站长想收紧门槛，也可以在后台配置里打开人工审核，改成提交后等管理员通过再进站，没通过会写明原因、改完资料还能重新申请。同一个账号支持多设备登录，在个人中心里可以随时把不用的设备踢下线，私信连接也会跟着立刻断开。

![登录页面](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/login.webp)

```mermaid
sequenceDiagram
    actor U as 用户
    participant W as 前端
    participant S as user 服务
    participant R as Redis
    participant I as im 服务

    U->>W: 填写注册信息
    W->>S: 请求滑块验证码
    U->>W: 拖动滑块完成拼图
    W->>S: 提交滑动轨迹
    S->>R: 写入一次性验证票据
    S-->>W: 返回票据
    W->>S: 携带票据请求短信/邮箱验证码
    U->>W: 输入验证码并提交注册
    alt 开启人工审核
        S->>S: 账号置为「待审核」
        Note over S: 管理员审核通过
    else 默认免审核
        S->>S: 账号直接置为「正常」
    end
    S-)I: 发送 user.approved 事件
    I-->>U: 推送欢迎通知
```

```mermaid
stateDiagram-v2
    direction LR
    state "待审核" as Pending
    state "正常使用" as Active
    state "已驳回" as Rejected

    [*] --> Active: 提交注册（默认免审核）
    [*] --> Pending: 提交注册（开启人工审核时）
    Pending --> Active: 管理员审核通过
    Pending --> Rejected: 管理员驳回（附原因）
    Rejected --> Pending: 修改资料后重新申请
```

目前没有单独的管理端前端页面，注册审核直接调后端的管理员接口，接口规格见[认证模块](https://github.com/pluchon/meng_center/blob/main/docs/auth.md)。

### 发帖与浏览

站里发帖直接用 Markdown 写，可以插多张配图、设封面和标签，写到一半也能先存草稿。主页顶部挂着几张水彩风插画横幅，往下可以按推荐、最新或热门刷帖子。评论区支持发图、发表情包、`@` 朋友和置顶；遇到喜欢的帖子可以分门别类塞进不同收藏夹，我还专门配了一套追番、游戏、技术、美食等主题的水彩封面和贴纸配色，挑起来挺顺眼。

![首页日常横幅：先把勺子放开](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/home-comic-sparkle.png)

![首页日常横幅：轮子得是圆的](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/home-comic-partners.png)

![帖子详情](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/post.webp)

![发帖页](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/editor.webp)

![默认收藏夹封面](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/profile-favourite-background.png)

![收藏夹预设封面：游戏](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/folder-cover-game.png)

帖子发布后会异步交给 AI 分析和审核——发帖本身不用等 AI 跑完，就算 AI 服务暂时不可用也能照常发帖。如果审核判定违规，帖子会自动退回草稿箱，并通过系统通知告知作者原因。

```mermaid
stateDiagram-v2
    direction LR
    state "草稿箱" as Draft
    state "已发布" as Published
    state "AI 分析与审核中" as Analyzing
    state "正常公开展示" as Visible

    [*] --> Draft: 保存草稿
    [*] --> Published: 直接发布
    Draft --> Published: 发布草稿
    Published --> Analyzing: 触发 post.published 事件
    Analyzing --> Visible: 审核通过，写入特征与索引
    Analyzing --> Draft: 判定违规，退回草稿箱并通知作者
```

### 搜索

搜索默认按「相关度」排序：先用向量检索召回最多 20 篇候选帖子，再让 AI 重排并判断哪些真正相关。如果向量服务或 AI 不可用，会自动退回关键词检索，保证搜索结果正常返回；切换到「热门」或「最新」排序时则直接走关键词检索。

![搜索结果页](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/search.webp)

```mermaid
flowchart TD
    Q([输入搜索词]) --> E[计算搜索词向量]
    E -->|成功| K[向量索引召回最多 20 篇候选]
    E -->|向量服务不可用| F[退回关键词检索]
    K --> V[二次校验帖子是否公开可见]
    V --> A{AI 重排与相关性判断}
    A -->|成功| R1([按 AI 给出的顺序返回])
    A -->|AI 不可用或结果异常| F
    F --> R2(["返回关键词结果（标记 semantic=false）"])
```

### 创作中心与成长体系

创作中心帮作者汇总了浏览、喜欢、评论和收藏数据，包含近期趋势图和帖子热度排行。图表库做了按需加载，只有点开可视化视图时才会加载。

![创作中心](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/creator.webp)

日常签到、发帖、发评论、给别人的帖子点赞都会增加经验值，经验值决定用户等级；同时还会累积积分（积分是独立的账户，目前只做记录）。成长中心集中展示等级之路、月度签到日历、今日任务和经验明细。

![成长中心](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/growth.webp)

```mermaid
flowchart LR
    SIGN([每日签到]) & POST([发帖]) & COMMENT([发评论]) & LIKE([点赞]) --> XP[增加经验值] & PT[增加积分]
    XP --> LV[计算并提升等级]
    LV -->|同一事务写入发件箱| OB[(等级事件发件箱)]
    OB -->|提交后投递，失败定时补发| USER[user 服务同步展示等级]
```

### 消息与个人中心

消息中心把私信、评论、喜欢和系统通知分开收着。私信里可以发字、发表情和图片，支持已读回执、撤回和屏蔽，顶栏的未读数靠一条 WebSocket 长连接实时跳动。

![消息中心](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/messages.webp)

个人中心里除了改昵称、签名、换绑邮箱手机、看关注粉丝和管理登录设备，还在换头像时内置了一批琪露诺、奶糖和小动物主题的预设头像，懒得自己找图也能直接挑。改完的昵称、签名和头像都会顺手过一遍 AI 审核，有问题会自动撤回并在消息里说明原因。

![个人中心](https://zlhimage.oss-cn-guangzhou.aliyuncs.com/item_picture/meng_center/readme/profile.webp)

## 架构

每个业务服务独占自己的 MySQL 数据库，绝不直接跨库读别人的表。

```mermaid
flowchart LR
    FE([用户端 Vue 3]) --> GW["gateway<br/>统一鉴权与路由"]

    subgraph BIZ [业务服务层]
        direction TB
        USER["user (8101)<br/>账号 · 资料 · 关注"]
        CONTENT["content (8102)<br/>帖子 · 评论 · 搜索"]
        GROWTH["growth (8103)<br/>签到 · 经验 · 积分"]
        IM["im (8104)<br/>私信 · 通知 · WS"]
        COMP["companion (8107)<br/>奶糖会话 · 记忆 · 限次"]
    end

    GW --> USER & CONTENT & GROWTH & IM & COMP

    CONTENT & IM & COMP -->|只读查询用户资料| USER
    CONTENT & GROWTH & COMP -->|同步请求计算| AI["ai (8106)<br/>Python 纯计算服务"]
    AI -.->|奶糖只读站内工具| CONTENT & GROWTH

    subgraph INFRA [基础设施层]
        direction TB
        MQ[(RabbitMQ<br/>跨服务事件)]
        DB[(MySQL 8<br/>每服务独立分库)]
        RD[(Redis<br/>会话 · 限流 · 缓存)]
        ES[(Elasticsearch<br/>仅 content 使用)]
    end

    BIZ --- INFRA
```

| 服务 | 端口 | 职责说明 |
|---|---:|---|
| `gateway` | 8080 | 路由转发、统一鉴权、注入身份请求头、拦截外部对内部路径的访问 |
| `user` | 8101 | 账号体系、登录认证、个人资料、注册审核、关注关系 |
| `content` | 8102 | 帖子、评论、点赞、收藏、关键词与向量索引、个性化推荐 |
| `growth` | 8103 | 经验值、等级计算、每日签到、积分记录 |
| `im` | 8104 | 私信聊天、互动与系统通知、WebSocket 实时推送 |
| `ai` | 8106 | 帖子理解、内容审核、推荐计算、奶糖单轮对话图（纯计算，不存业务状态） |
| `companion` | 8107 | 奶糖助手的会话编排、长期记忆维护、调用限次 |

核心防耦合规则（详见[架构设计](https://github.com/pluchon/meng_center/blob/main/docs/architecture.md)）：

- **同步调用只读且定死方向**：同步调用只允许出现在固定方向上，全部只读、调用深度为 1。唯一的例外是奶糖对话：`companion` 调 `ai` 后，`ai` 的站内工具会只读调用 `content` 和 `growth`。
- **跨服务联动全走事件**：一件事发生后需要其他服务跟着反应时，一律在事务提交后发送 RabbitMQ 事件；会改变其他服务状态的事件（AI 分析、等级变化）走事务发件箱，消息队列故障时不丢。
- **Java 掌握业务权威状态**：权限、额度、计费和最终业务状态全部由 Java 服务决定；Python `ai` 服务只做计算和给建议，不能绕过业务服务直接改数据。
- **网关统一收口身份**：下游服务只认网关注入的身份请求头，绝不信任前端传来的用户 ID 和角色。

### 一次发帖背后的事件流

```mermaid
sequenceDiagram
    actor U as 作者
    participant C as content 服务
    participant MQ as RabbitMQ
    participant G as growth 服务
    participant A as ai 服务
    participant I as im 服务

    U->>C: 发布帖子
    C->>C: 保存帖子并写入本地事件发件箱 (Outbox)
    C-->>U: 立即返回帖子 ID
    C-)MQ: 发送 post.published
    MQ-)G: 消费事件，增加发帖经验与积分
    MQ-)A: 消费事件，异步分析帖子
    A->>A: 提炼主题、评估质量、审核内容、计算向量
    A-)MQ: 发送 post.analyzed
    MQ-)C: 写入帖子特征与向量索引
    alt 审核判定违规
        C->>C: 将帖子退回草稿箱
        C-)MQ: 发送 post.review-changed
        MQ-)I: 向作者发送违规退回通知与原因
    end
```

### 模型分工

所有大模型能力统一经由阿里云百炼接入：

```mermaid
flowchart LR
    subgraph BAILIAN [阿里云百炼统一接入]
        DS[DeepSeek V4.1 Flash 1017] --> D1[奶糖日常说话与看图] & D2[受限联网搜索]
        QF[Qwen3.8 Flash] --> Q1[奶糖主 Agent · 打分 · 口语稿改写]
        QM[Qwen3.8 Max] --> Q2[发帖辅助写作 · 审核复核]
        EM[Qwen3.7 Embedding Flash] --> E1[1024 维文本向量计算]
        RK[Qwen3.7 Rerank] --> R1[检索候选重排]
        IMG[Qwen Image 3.0 Pro] --> I1[生成帖子封面图]
        TTS[Qwen-Audio-3.1-TTS-Flash] --> T1[奶糖气泡语音合成]
    end
```

### 技术栈

| 层级 | 选型 |
|---|---|
| Java 后端 | JDK 17、Spring Boot 4.0、Spring Cloud 2025.1、Spring Cloud Alibaba、MyBatis-Plus、Flyway |
| AI 服务 | Python 3.12、FastAPI、LangChain 1.x、LangGraph 1.x、uv |
| 中间件 | MySQL 8、Redis、RabbitMQ、Elasticsearch、Nacos、xxl-job |
| 前端 | Vue 3、vue-router、Pinia、Axios、Element Plus、SCSS、Vite |
| 运行方式 | Docker Compose 启动本地中间件，业务服务以 JAR 和 uvicorn 在本机直接运行 |

### 目录结构

```text
meng_center/
├── docs/                 项目文档
├── deploy/               Docker Compose、Nacos 配置、初始化与启动脚本
├── java_backend/         Java 后端（Maven 多模块）
├── python_ai/            Python AI 服务
├── vue_front/            Vue 3 用户端前端
├── verification/         联调、压测与浏览器自动化验证脚本
└── meng_center_demo.mp4  92 秒项目演示视频
```

Java 后端里每个业务域对应顶层的一个 server 模块，各域对外暴露的内部契约统一放在 `meng-api` 下：

```text
java_backend/
├── meng-common/       统一响应、异常与业务码、通用工具、分页、JWT、Web 拦截器
├── meng-api/          各域对外契约：内部只读接口、DTO/VO、MQ 事件体
├── meng-gateway/      网关服务
├── meng-user/         用户域服务
├── meng-content/      内容域服务
├── meng-growth/       成长域服务
├── meng-im/           消息域服务
└── meng-companion/    奶糖助手服务
```

## 故障与降级

任何一个依赖出问题，都尽量只影响它负责的那一块，其余功能照常可用。

```mermaid
flowchart LR
    subgraph AI_DEG [AI 与检索降级]
        A1([Python AI 连续失败 3 次]) --> A2[触发读路径熔断] --> A3[语义搜索退回关键词检索]
        A1 --> A4[奶糖切离线态并播放离线语音]
        E1([ES 不可用]) --> E2[搜索退回 MySQL 标题匹配]
        E1 --> E3[审核结论先落库，定时任务补写向量]
    end

    subgraph INFRA_DEG [消息与会话韧性]
        M1([RabbitMQ 故障 / 消费异常]) --> M2[事件留在事务发件箱，恢复后补发]
        M1 --> M3["1/3/9/27s 指数退避 → 死信队列可回放"]
        R1([Redis 不可用]) --> R2[网关返回 503，前端保留登录态不误踢]
    end
```

下表是逐个停掉依赖后实测的表现：

| 停掉的依赖 | 受影响的功能 | 表现 |
|---|---|---|
| Python AI 服务 | 语义搜索、相关推荐 | 自动退回关键词检索和向量顺序；连续失败 3 次后熔断一段时间，不让每个请求都等满超时 |
| | 发帖 AI 辅助、成长总结、创作复盘 | 返回「AI 暂时没空」，没生成成功的不扣当天次数 |
| | 奶糖 | 显示离线并播放离线语音；次数用完时只跑一次危机判断，不跑完整链路 |
| Elasticsearch | 搜索、相关推荐 | 搜索退回 MySQL 标题匹配，相关推荐返回空，页面其他部分不受影响 |
| | AI 分析结果写向量 | 审核结论照常保存，帖子标为待重审，由定时任务补写向量 |
| RabbitMQ | 点赞、签到、注册等 | 操作照常成功；等级事件留在发件箱，恢复后补发；消费失败按 1、3、9、27 秒退避重试，仍失败进死信队列，可用 `deploy/scripts/Replay-DeadLetters.ps1` 放回 |
| Redis | 登录会话 | 网关返回 503「服务暂时不可用」；前端不把这种情况当成未登录，留在当前页面等恢复 |
| 某个业务服务 | 走它的接口 | 网关连接 2 秒、响应 30 秒超时后返回 503/504，不让卡住的下游一直占着连接 |

另外的几条边界保护：超大页码统一返回 400；发帖配图、私信图片按长边上限解码，超大图片不会耗尽内存；私信长连接每人最多 8 条、刷帧会被断开；昵称和签名去掉零宽字符与文字方向控制符，长度按看得见的字数计算。

## 目前还没做的部分与源码仓库

作为一个练手和兴趣项目，萌部落还有几块刻意先放着没做：管理端前端页面目前没有单独做，只保留了后端接口；积分现在只记流水，还没接兑换场景；也暂时只配了本机开发环境，还没上云服务器。

如果你想在本机把整套微服务和奶糖助手跑起来，或者看更细的架构约定、联调测试脚本和分模块设计文档，都可以直接去 [GitHub 仓库](https://github.com/pluchon/meng_center) 查阅 README 与 `docs/` 目录（核心架构见[架构设计](https://github.com/pluchon/meng_center/blob/main/docs/architecture.md)，奶糖细节见[奶糖助手](https://github.com/pluchon/meng_center/blob/main/docs/meng.md)）。
