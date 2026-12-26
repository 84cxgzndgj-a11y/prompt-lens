import crypto from 'node:crypto';
import type {
  DetectedDomain,
  DomainMode,
  ExpandResult,
  PolishResult,
  PresetExample,
  PromptSegment,
  TermCategory,
  TermOption,
  TermSegment,
} from '../shared/types.js';

export const PRESET_EXAMPLES: PresetExample[] = [
  {
    id: 'wuxia-bamboo',
    label: '竹林白袍大侠舞剑',
    domain: 'image',
    prompt: '生成图片：白袍大侠，头戴斗笠，在竹林中舞剑，有竹叶落下',
  },
  {
    id: 'login-api',
    label: '用户登录注册接口',
    domain: 'code',
    prompt: '帮我做一个用户登录注册接口',
  },
  {
    id: 'saas-dashboard',
    label: 'SaaS 仪表盘首页',
    domain: 'code',
    prompt: '设计一个现代 SaaS 数据仪表盘首页',
  },
];

const TERM_DICTIONARY: Record<string, { category: TermCategory; categoryLabel: string; brief: string; options: TermOption[] }> = {
  // Image — Lighting
  '丁达尔效应碎光': {
    category: 'lighting',
    categoryLabel: '光学',
    brief: '光线穿过缝隙或雾气时形成的可见光束',
    options: [
      { label: '丁达尔效应碎光', brief: '光线穿透缝隙与薄雾形成的明显光柱' },
      { label: '体积雾散射光', brief: '空气中弥漫柔光，增强空间纵深感' },
      { label: '斑驳树影漫射', brief: '叶片遮挡后在地面与衣袍投下碎影' },
      { label: '晨曦金色斜射光', brief: '低角度暖金光线拉长轮廓投影' },
      { label: '逆光光晕溢出', brief: '强背光在边缘产生柔和的发光溢色' },
      { label: '冷调月光透射', brief: '青蓝清冷光束营造幽静神秘氛围' },
    ],
  },
  '轮廓光': {
    category: 'lighting',
    categoryLabel: '光影',
    brief: '勾勒主体边缘高光，把人物从背景剥离',
    options: [
      { label: '轮廓光', brief: '主体边缘一圈亮线，突出剪影层次' },
      { label: '强背光金边', brief: '暖色强边缘光，强化史诗感与空气感' },
      { label: '双侧夹光', brief: '左右两侧对称打亮边缘，立体感强烈' },
      { label: '冷暖双色边缘光', brief: '一侧冷青一侧暖橙，增强电影戏剧张力' },
      { label: '自然环境微光', brief: '克制柔和的边缘反光，画面更写实' },
    ],
  },
  '伦勃朗式布光': {
    category: 'lighting',
    categoryLabel: '布光',
    brief: '暗侧颧骨呈现标志性倒三角高光',
    options: [
      { label: '伦勃朗式布光', brief: '暗侧脸颊形成倒三角亮区，戏剧张力强' },
      { label: '蝴蝶光（派拉蒙光）', brief: '正上方主光，鼻下呈蝶形阴影，显立体精致' },
      { label: '分割光（阴阳脸布光）', brief: '正侧面打光，明暗严格对半，冲突感强烈' },
      { label: '环形光', brief: '斜上方柔光，鼻侧形成小弧影，兼顾自然与立体' },
      { label: '高调柔光', brief: '大面积均匀散射光，通透柔和少阴影' },
      { label: '低调硬光', brief: '高反差硬阴影，情绪冷峻厚重' },
      { label: '青橙电影级双色布光', brief: '冷暖补光对比，典型大片银幕质感' },
    ],
  },
  // Image — Material
  '次表面散射': {
    category: 'material',
    categoryLabel: '材质',
    brief: '光线穿透半透明表层并在内部散射出的通透感',
    options: [
      { label: '次表面散射', brief: '光线透入薄材质内部再散出，温润通透' },
      { label: '各向异性金属高光', brief: '剑身随拉丝纹理呈现出狭长锋利的流光' },
      { label: '菲涅尔边缘反射', brief: '掠射角反光更强，凸显材质折射与锋芒' },
      { label: '水墨晕染笔触质感', brief: '边缘带宣纸纤维与墨色自然扩散韵味' },
      { label: '丝绸物理褶皱垂坠', brief: '白袍随挥剑气流产生细腻光影与织物纹理' },
      { label: '玉质半透明冷光', brief: '柔和内敛的微透光泽，更具东方器物感' },
    ],
  },
  // Image — Composition
  '低机位广角构图': {
    category: 'composition',
    categoryLabel: '构图',
    brief: '自下而上仰拍并拉宽视野，放大人物气势',
    options: [
      { label: '低机位广角构图', brief: '仰拍拉长纵深，凸显侠客孤高气场' },
      { label: '三分法留白构图', brief: '人物居黄金交点，竹海大面积留白呼吸感强' },
      { label: '前景虚化框架构图', brief: '近处竹叶虚化成景框，增强窥视与纵深感' },
      { label: '对角线动态构图', brief: '顺应剑势斜切画面，瞬间动作张力拉满' },
      { label: '2.39:1 宽银幕电影构图', brief: '横向宽画幅叙事，天然带有银幕质感' },
      { label: '中长焦浅景深压缩', brief: '虚化背景竹林形成层叠色块，聚焦神情' },
    ],
  },
  '电影级胶片颗粒': {
    category: 'style',
    categoryLabel: '质感',
    brief: '模拟胶片暗部颗粒与柔和色阶过渡',
    options: [
      { label: '电影级胶片颗粒', brief: '微弱有机噪点与温润暗部，去数码廉价感' },
      { label: '新中式写意水墨风', brief: '保留宣纸留白与飞白笔意，东方意境浓郁' },
      { label: '写实摄影级 PBR 渲染', brief: '物理准确的材质反射与自然动态模糊' },
      { label: '低饱和莫兰迪青灰调', brief: '克制灰绿与月白色阶，清冷高级耐看' },
      { label: '胡金铨武侠片调色', brief: '翠绿与暖金高对比，古典胶片韵味' },
    ],
  },
  '动态模糊残影': {
    category: 'composition',
    categoryLabel: '动态',
    brief: '高速挥剑与落叶留下的方向性拖影',
    options: [
      { label: '动态模糊残影', brief: '剑尖与落叶拖出速度线，动作更流畅' },
      { label: '高速快门定格', brief: '冻结每一片竹叶与水珠的锐利细节' },
      { label: '慢门拉丝光轨', brief: '剑气化作连贯光弧，极具视觉冲击' },
      { label: '微距景深焦点锁定', brief: '焦点锁死剑锋或斗笠边缘，前后自然虚化' },
    ],
  },
  // Code — Auth/API
  'JWT 双 Token 鉴权': {
    category: 'architecture',
    categoryLabel: '鉴权',
    brief: '短效 Access Token 配合可吊销 Refresh Token',
    options: [
      { label: 'JWT 双 Token 鉴权', brief: '无状态短令牌 + 可轮换长令牌，兼顾安全与扩展' },
      { label: 'HttpOnly Session Cookie', brief: '服务端管理会话，天然防 XSS 窃取令牌' },
      { label: 'OAuth 2.0 + PKCE', brief: '适合第三方登录与单页/移动端安全授权' },
      { label: 'Passkey / WebAuthn 无密码登录', brief: '基于公钥与生物识别，抗钓鱼安全性极高' },
      { label: 'PASETO 加密令牌', brief: '避免 JWT 算法混淆漏洞的现代令牌标准' },
    ],
  },
  'Argon2id 密码哈希': {
    category: 'architecture',
    categoryLabel: '安全',
    brief: '内存硬化的现代密码散列算法，抗 GPU 暴力破解',
    options: [
      { label: 'Argon2id 密码哈希', brief: '密码竞赛优胜算法，防侧信道与 GPU 爆破' },
      { label: 'bcrypt（cost >= 12）', brief: '生态成熟稳定，跨语言支持广泛' },
      { label: 'scrypt 密钥派生', brief: 'Node.js 内置可用，具备内存硬化特性' },
      { label: 'PBKDF2-HMAC-SHA256', brief: '符合传统合规标准，硬件兼容性极佳' },
    ],
  },
  '滑动窗口限流': {
    category: 'engineering',
    categoryLabel: '防刷',
    brief: '平滑统计近 N 分钟请求数，防止临界点突发',
    options: [
      { label: '滑动窗口限流', brief: '边界平滑，避免固定窗口的瞬时双倍流量' },
      { label: '令牌桶限流', brief: '允许适度突发流量，同时限制平均速率' },
      { label: '漏桶限流', brief: '恒定速率放行，强力平滑下游数据库压力' },
      { label: '指数退避账户锁定', brief: '连续失败时逐步拉长冷却时间，防撞库' },
      { label: '按 IP + 账号双维度限流', brief: '同时拦截单 IP 扫描与分布式爆破' },
    ],
  },
  'Zod 入参校验': {
    category: 'engineering',
    categoryLabel: '校验',
    brief: 'TypeScript 优先的运行时 Schema 校验与类型推导',
    options: [
      { label: 'Zod 入参校验', brief: '一份 Schema 同时生成运行时校验与 TS 类型' },
      { label: 'Valibot 轻量校验', brief: 'Tree-shaking 友好，包体积显著更小' },
      { label: 'TypeBox JSON Schema', brief: '零拷贝性能优异，契合 Fastify / OpenAPI' },
      { label: 'Joi / Yup 声明式校验', brief: '老牌生态完善，报错文案定制方便' },
      { label: 'Pydantic（Python）', brief: 'FastAPI 默认标配，自动输出 OpenAPI 文档' },
    ],
  },
  '统一错误码规范': {
    category: 'engineering',
    categoryLabel: '契约',
    brief: '返回结构化错误码与可追踪 requestId，不泄露内部堆栈',
    options: [
      { label: '统一错误码规范', brief: '固定 code/message/requestId，前后端协作顺滑' },
      { label: 'RFC 9457 Problem Details', brief: '标准 HTTP 错误响应格式，通用度高' },
      { label: '防账号枚举统一提示', brief: '登录失败统一返回“账号或密码错误”，防探测' },
      { label: 'OpenAPI 3.1 契约优先', brief: '先定义接口规范，再自动生成 SDK 与校验' },
    ],
  },
  // Code — Dashboard/UI
  'Bento Grid 网格布局': {
    category: 'composition',
    categoryLabel: '布局',
    brief: '大小错落的圆角卡片模块，信息层级一目了然',
    options: [
      { label: 'Bento Grid 网格布局', brief: '非对称模块卡片，适合突出核心 KPI 与次级图表' },
      { label: '经典 12 栏响应式栅格', brief: '规则严谨，复杂报表与多端自适应最稳' },
      { label: '左侧导航 + 主画布分栏', brief: '中后台标配结构，扩展二级菜单成本低' },
      { label: 'Split View 主从对照布局', brief: '左列表右详情，适合高频运维与工单处理' },
      { label: 'Command-first 命令中心布局', brief: '围绕快捷检索与操作流组织信息' },
    ],
  },
  '微交互弹簧动效': {
    category: 'style',
    categoryLabel: '动效',
    brief: '基于物理阻尼的轻快过渡，提升操作跟手感',
    options: [
      { label: '微交互弹簧动效', brief: '带柔和回弹，卡片切换与弹窗更灵动' },
      { label: '克制企业级线性缓动', brief: '150ms 内干脆利落，高频办公不拖泥带水' },
      { label: '数字滚动计数动画', brief: '指标刷新时平滑过渡，增强数据变化感知' },
      { label: 'View Transitions 共享元素过渡', brief: '详情展开时视觉连贯，保持空间心智' },
    ],
  },
  '语义化状态色阶': {
    category: 'style',
    categoryLabel: '配色',
    brief: '用一致的色板区分正常、预警、异常与中性指标',
    options: [
      { label: '语义化状态色阶', brief: '明暗主题自动适配，告警色克制不刺眼' },
      { label: '高对比无障碍色板（WCAG AA）', brief: '兼顾色觉障碍用户与弱光环境可读性' },
      { label: '单色强调极简风', brief: '90% 中性灰白，仅在关键趋势上点缀品牌色' },
      { label: '毛玻璃暗色科技风', brief: '深色底配合低透明层次面板，夜间观感佳' },
    ],
  },
  '骨架屏渐进加载': {
    category: 'engineering',
    categoryLabel: '性能',
    brief: '先呈现结构占位再逐块填入真实数据，减少等待焦虑',
    options: [
      { label: '骨架屏渐进加载', brief: '布局零抖动（CLS 低），首屏感知更快' },
      { label: 'Stale-While-Revalidate 缓存', brief: '先秒开旧数据，后台静默拉新无缝更新' },
      { label: '虚拟滚动列表', brief: '万级日志或表格行仍保持 60fps 流畅滚动' },
      { label: '流式 Suspense 分区渲染', brief: '慢查询图表不阻塞核心 KPI 卡片展示' },
    ],
  },
  // Writing / General
  '金字塔结构': {
    category: 'concept',
    categoryLabel: '结构',
    brief: '结论先行，再逐层用要点与论据支撑',
    options: [
      { label: '金字塔结构', brief: '先抛核心结论，再展开 3 点论据，阅读效率高' },
      { label: 'SCQA 叙事框架', brief: '情境-冲突-问题-答案，适合立项与说服场景' },
      { label: '问题-根因-方案三段式', brief: '适合复盘报告、排障总结与技术评审' },
      { label: '对比矩阵表格', brief: '多方案横向权衡利弊，便于快速拍板' },
    ],
  },
  '高信噪比克制文风': {
    category: 'style',
    categoryLabel: '文风',
    brief: '删除空话套话，每句话都提供具体信息或判断',
    options: [
      { label: '高信噪比克制文风', brief: '短句精准、不堆形容词，专业度与可读性兼顾' },
      { label: '通俗类比科普口吻', brief: '用生活例子拆解抽象概念，降低外行理解门槛' },
      { label: '执行摘要（TL;DR）决策风', brief: '面向管理者，突出风险、成本与可执行动作' },
      { label: '严谨学术论述口吻', brief: '界定前提与边界条件，逻辑严密可追溯' },
    ],
  },
  '可量化验收指标': {
    category: 'concept',
    categoryLabel: '目标',
    brief: '明确成功标准与数字边界，避免模糊的“更好”',
    options: [
      { label: '可量化验收指标', brief: '用具体阈值、耗时或转化率锚定产出质量' },
      { label: '反例与边界约束', brief: '先说明“不要做什么”，显著降低模型跑偏率' },
      { label: '分阶段里程碑拆解', brief: '按 MVP → 迭代 → 稳定化划分交付范围' },
      { label: '受众视角校准', brief: '根据读者背景调整术语密度与篇幅深度' },
    ],
  },
};

export function detectDomainHeuristically(prompt: string, requested: DomainMode): DetectedDomain {
  if (requested !== 'auto') return requested;
  const lower = prompt.toLowerCase();
  const imageScore = [
    '图', '画', '生图', '摄影', '海报', '插画', '壁纸', '镜头', '光影', '大侠', '人物', '场景',
    '风格', '4k', '8k', 'image', 'photo', 'render', 'portrait', 'illustration', 'midjourney',
  ].filter((kw) => lower.includes(kw)).length;
  const codeScore = [
    '代码', '接口', 'api', '后端', '前端', '组件', '数据库', '登录', '注册', '架构', '函数',
    '算法', 'bug', '重构', '仪表盘', 'dashboard', 'react', 'vue', 'node', 'python', 'sql',
    'saas', 'ui', '页面', 'app', '插件', '脚本', '部署', '测试',
  ].filter((kw) => lower.includes(kw)).length;

  if (imageScore > codeScore && imageScore > 0) return 'image';
  if (codeScore > 0) return 'code';
  return 'writing';
}

function makeText(value: string): PromptSegment {
  return { id: `t_${crypto.randomUUID().slice(0, 8)}`, type: 'text', value };
}

function makeTermFromDict(value: string): TermSegment {
  const info = TERM_DICTIONARY[value];
  const fallback = {
    category: 'concept' as TermCategory,
    categoryLabel: '概念',
    brief: '可点击切换同维度专业术语',
    options: [{ label: value, brief: '当前选中的专业表达' }],
  };
  const data = info ?? fallback;
  return {
    id: `m_${crypto.randomUUID().slice(0, 8)}`,
    type: 'term',
    value,
    originalValue: value,
    category: data.category,
    categoryLabel: data.categoryLabel,
    brief: data.brief,
    options: data.options.map((o) => ({ ...o })),
    optionsStatus: 'ready',
  };
}

export function expandPromptDemo(prompt: string, requestedDomain: DomainMode): ExpandResult {
  const trimmed = prompt.trim();
  const detectedDomain = detectDomainHeuristically(trimmed, requestedDomain);

  let segments: PromptSegment[];

  if (trimmed.includes('白袍大侠') || (trimmed.includes('竹林') && trimmed.includes('舞剑'))) {
    segments = [
      makeText('一位白袍大侠，头戴斗笠，在竹林中舞剑，有竹叶落下。背光透射，透过竹林轮廓间形成'),
      makeTermFromDict('丁达尔效应碎光'),
      makeText('，人物边缘带有'),
      makeTermFromDict('轮廓光'),
      makeText('。剑身金属与竹叶表面呈现细腻的'),
      makeTermFromDict('次表面散射'),
      makeText('，人物面部采用'),
      makeTermFromDict('伦勃朗式布光'),
      makeText('，配合'),
      makeTermFromDict('低机位广角构图'),
      makeText('与'),
      makeTermFromDict('动态模糊残影'),
      makeText('，整体呈现'),
      makeTermFromDict('电影级胶片颗粒'),
      makeText('的武侠电影质感。'),
    ];
  } else if (trimmed.includes('登录') && (trimmed.includes('接口') || trimmed.includes('注册') || trimmed.includes('api'))) {
    segments = [
      makeText('设计并实现生产级用户登录与注册接口，采用 '),
      makeTermFromDict('JWT 双 Token 鉴权'),
      makeText(' 管理会话，密码存储使用 '),
      makeTermFromDict('Argon2id 密码哈希'),
      makeText('；针对暴力破解接入 '),
      makeTermFromDict('滑动窗口限流'),
      makeText('，所有请求体通过 '),
      makeTermFromDict('Zod 入参校验'),
      makeText('，响应遵循 '),
      makeTermFromDict('统一错误码规范'),
      makeText('。请给出目录结构、核心代码、数据库表约束及关键边界测试用例。'),
    ];
  } else if (trimmed.includes('仪表盘') || trimmed.toLowerCase().includes('dashboard') || trimmed.toLowerCase().includes('saas')) {
    segments = [
      makeText('设计一个现代 SaaS 数据仪表盘首页，主内容区采用 '),
      makeTermFromDict('Bento Grid 网格布局'),
      makeText(' 突出核心 KPI 与趋势图；配色遵循 '),
      makeTermFromDict('语义化状态色阶'),
      makeText('，交互层加入 '),
      makeTermFromDict('微交互弹簧动效'),
      makeText('，数据请求期间使用 '),
      makeTermFromDict('骨架屏渐进加载'),
      makeText(' 保证首屏流畅与布局稳定。请输出完整可运行组件与响应式断点设计。'),
    ];
  } else if (detectedDomain === 'image') {
    const cleanPrompt = trimmed.replace(/^生成图片[:：]\s*/, '').replace(/[。！!]+$/, '');
    segments = [
      makeText(`${cleanPrompt}。画面光线采用`),
      makeTermFromDict('伦勃朗式布光'),
      makeText('并结合背景穿透的'),
      makeTermFromDict('丁达尔效应碎光'),
      makeText('，主体材质呈现细腻的'),
      makeTermFromDict('次表面散射'),
      makeText('，镜头采用'),
      makeTermFromDict('低机位广角构图'),
      makeText('，最终呈现'),
      makeTermFromDict('电影级胶片颗粒'),
      makeText('的高级视觉质感。'),
    ];
  } else if (detectedDomain === 'code') {
    const cleanPrompt = trimmed.replace(/[。！!]+$/, '');
    segments = [
      makeText(`${cleanPrompt}。整体实现注重生产可用性：边界输入使用 `),
      makeTermFromDict('Zod 入参校验'),
      makeText('，异常返回遵循 '),
      makeTermFromDict('统一错误码规范'),
      makeText('，接口层配合 '),
      makeTermFromDict('滑动窗口限流'),
      makeText(' 保障稳定性，交互/渲染路径优先采用 '),
      makeTermFromDict('骨架屏渐进加载'),
      makeText('。请先说明设计取舍，再给出完整实现与验证步骤。'),
    ];
  } else {
    const cleanPrompt = trimmed.replace(/[。！!]+$/, '');
    segments = [
      makeText(`围绕“${cleanPrompt}”进行输出，组织方式采用 `),
      makeTermFromDict('金字塔结构'),
      makeText('，语言保持 '),
      makeTermFromDict('高信噪比克制文风'),
      makeText('，并在关键处明确 '),
      makeTermFromDict('可量化验收指标'),
      makeText('。请避免空泛铺陈，直接给出可落地的完整内容。'),
    ];
  }

  return {
    requestId: crypto.randomUUID(),
    detectedDomain,
    sourcePrompt: trimmed,
    engineMode: 'demo',
    segments,
  };
}

export function fetchTermOptionsDemo(
  term: string,
  domain: DetectedDomain,
  category?: TermCategory,
): TermOption[] {
  const exact = TERM_DICTIONARY[term];
  if (exact) {
    return exact.options.map((o) => ({ ...o }));
  }

  // Try matching by partial term key
  for (const [key, val] of Object.entries(TERM_DICTIONARY)) {
    if (key.includes(term) || term.includes(key)) {
      return val.options.map((o) => ({ ...o }));
    }
  }

  // Match by category or domain fallback
  if (category) {
    for (const val of Object.values(TERM_DICTIONARY)) {
      if (val.category === category) {
        return [
          { label: term, brief: '当前选中的专业表达' },
          ...val.options.filter((o) => o.label !== term).slice(0, 5),
        ];
      }
    }
  }

  if (domain === 'image') {
    return [
      { label: term, brief: '当前选中的视觉术语' },
      ...TERM_DICTIONARY['伦勃朗式布光'].options.slice(0, 4),
    ];
  }
  if (domain === 'code') {
    return [
      { label: term, brief: '当前选中的工程术语' },
      ...TERM_DICTIONARY['统一错误码规范'].options,
    ];
  }
  return [
    { label: term, brief: '当前选中的表达方式' },
    ...TERM_DICTIONARY['高信噪比克制文风'].options,
  ];
}

export function polishPromptDemo(segments: PromptSegment[]): PolishResult {
  const termValues = segments
    .filter((s): s is TermSegment => s.type === 'term')
    .map((s) => s.value);
  const joinedTerms = termValues.join(' ');
  const hasPasskey = termValues.some((v) => /passkey|webauthn/i.test(v));

  let desiredMood: string | null = null;
  if (joinedTerms.includes('水墨')) {
    desiredMood = '的东方写意水墨意境。';
  } else if (joinedTerms.includes('霓虹') || joinedTerms.includes('赛博')) {
    desiredMood = '的赛博武侠光影氛围。';
  } else if (
    joinedTerms.includes('冷调') ||
    joinedTerms.includes('月光') ||
    joinedTerms.includes('低调') ||
    joinedTerms.includes('莫兰迪')
  ) {
    desiredMood = '的清冷孤寂武侠映画质感。';
  } else if (
    joinedTerms.includes('暖') ||
    joinedTerms.includes('晨曦') ||
    joinedTerms.includes('金边') ||
    joinedTerms.includes('胡金铨')
  ) {
    desiredMood = '的暖金史诗武侠质感。';
  } else if (termValues.includes('电影级胶片颗粒')) {
    desiredMood = '的武侠电影质感。';
  }

  const moodPattern = /(的武侠电影质感。|的东方写意水墨意境。|的赛博武侠光影氛围。|的清冷孤寂武侠映画质感。|的暖金史诗武侠质感。)/;

  let changed = false;
  const notes: string[] = [];

  const nextSegments = segments.map((seg, idx) => {
    if (seg.type !== 'text') return seg;
    let value = seg.value
      .replace(/，\s*，/g, '，')
      .replace(/。\s*。/g, '。')
      .replace(/\s{2,}/g, ' ');

    const prev = segments[idx - 1];
    if (prev?.type === 'term' && prev.value !== prev.originalValue) {
      if (prev.value.includes('光') && value.startsWith('光')) {
        value = value.replace(/^光/, '');
        notes.push('去除了重复用字');
      }
    }

    if (desiredMood && moodPattern.test(value)) {
      const updated = value.replace(moodPattern, desiredMood);
      if (updated !== value) {
        value = updated;
        notes.push(`结尾氛围已呼应为“${desiredMood.replace(/^的|。$/g, '')}”`);
      }
    }

    if (hasPasskey && value.includes('密码存储使用')) {
      value = value.replace('密码存储使用', '并兼容可选的');
      notes.push('已将“密码存储使用”平滑调整为兼容表述');
    } else if (!hasPasskey && value.includes('并兼容可选的')) {
      value = value.replace('并兼容可选的', '密码存储使用');
      notes.push('已恢复“密码存储使用”衔接表述');
    }

    if (value !== seg.value) {
      changed = true;
      return { ...seg, value };
    }
    return seg;
  });

  const uniqueNotes = Array.from(new Set(notes));

  return {
    segments: nextSegments,
    engineMode: 'demo',
    changed,
    summary: changed
      ? `已完成一致性润色：${uniqueNotes.join('；')}（所有高亮术语保持不变）。`
      : '当前连接词已足够连贯（切换为 Live API 后可获得更深度的语境微调）。',
  };
}
