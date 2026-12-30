import { describe, expect, it } from 'vitest';
import { classifyBitableAction, looksLikeAssistantWorkRequest } from '../../server/intent';

/**
 * 线上复现：群成员贴了一份 14 项的「# 待办」清单（`* [ ]` 格式），
 * 其中零散出现“看板液晶屏位置”“生成的智能体演示POC”“补充/完善”等词，
 * 旧实现会把它误判成“优化/初始化多维表格”，导致任务被吞掉、机器人去改表。
 * 清单原文来自线上消息（与 .state/check-classify.ts 的 pasted 保持一致）。
 */
const REAL_PASTED_TODO_LIST = `# 待办

* [ ] 确认设备培训时间：年前和售后确认3D打印机等设备的具体培训时间，优先约在年后过年后第一波（来自蒋晓捷） @陆世平

* [ ] 确认车间配套要求：核实车间通风有害气体标准、防尘措施、弱电插座电池保护、看板液晶屏位置、产线网络摄像头部署、网络布线方案等相关配套要求（来自蒋晓捷） @陆世平

* [ ] 评估可视化项目方案：评估项目状态可视化拓扑系统的开发工作量与可行性，可先绘制流程图并补充进度信息逐步完善（来自蒋晓捷） @方言

* [ ] 约见视觉设计候选人：下周与美院背景的视觉设计候选人会面沟通，评估其APP、网页视觉美化相关的能力（来自蒋晓捷） @马骏

* [ ] 确认设备停机维护要求：确认过年期间设备喷头防堵塞的合理打印维护周期，安排上海相关人员定期操作（来自蒋晓捷） @陆世平

* [ ] 落实3D打印材料选型：调研确定3D打印所用树脂材料，锁定主供应商并储备备用供应商，兼顾透明款效果评估（来自薛昭） @陆世平

* [ ] 确定美甲胶水方案：测试对比两款美甲胶水的使用便捷性、取卸难度、不伤指甲和穿戴甲的属性，选定最终使用方案（来自蒋晓捷） @陆世平

* [ ] 梳理穿戴甲通用尺码：调研市面主流穿戴甲通用尺寸，筛选出四五个适配大众的标准尺码规格（来自蒋晓捷） @陆世平

* [ ] 出具硬件架构方案：梳理明确系统整体硬件架构，统计所需设备、服务器、网络等资源，形成方案后启动采购（来自蒋晓捷） @马骏 @方言

* [ ] 推进收纳盒相关工作：马总出具美甲配套收纳盒方案，陆世平对接生产厂商完成生产或成品采购修改（来自蒋晓捷） @陆世平 @马骏

* [ ] 开通车间宽带：元旦之后安排完成车间网络宽带开通，保障车间设备联网需求（来自蒋晓捷） @陆世平

* [ ] 开发刑侦场景POC demo：基于公开刑侦资料，使用千问或DeepSeek开发刑侦线勘笔录生成的智能体演示POC，对接语音处理能力实现完整演示流程（来自马骏） @方言

* [ ] 提供7寸屏规格信息：绘制7寸屏适配的设备模型，整理屏幕详细规格参数发给方言用于前端适配，必要时可配套提供树莓派等调试硬件（来自蒋晓捷） @薛昭

* [ ] 落实车间保密措施：用定制logo遮挡车间设备型号，张贴禁止拍照标识，做好车间信息保密管理（来自蒋晓捷） @陆世平`;

function countMarkdownTodoItems(text: string): number {
  return (text.match(/^\s*\* \[ \]/gm) || []).length;
}

describe('真实 14 项「# 待办」清单不能被误判为多维表格动作', () => {
  it('复现文本确实包含 14 个 `* [ ]` 条目，以及“看板液晶屏位置”“生成的智能体演示POC”触发词', () => {
    expect(countMarkdownTodoItems(REAL_PASTED_TODO_LIST)).toBe(14);
    expect(REAL_PASTED_TODO_LIST).toContain('看板液晶屏位置');
    expect(REAL_PASTED_TODO_LIST).toContain('生成的智能体演示POC');
  });

  it('整份 14 项任务清单 → null（交给任务抽取，不执行初始化/优化）', () => {
    expect(classifyBitableAction(REAL_PASTED_TODO_LIST)).toBeNull();
  });

  it('整份清单不被当成“对助手/系统本身的改进请求”（否则 planIntent 会拦截建任务）', () => {
    expect(looksLikeAssistantWorkRequest(REAL_PASTED_TODO_LIST)).toBe(false);
  });

  it('清单里零散命中的“看板 / 生成的智能体 / 补充完善”等片段，单独出现也返回 null', () => {
    expect(classifyBitableAction('看板液晶屏位置、产线网络摄像头部署')).toBeNull();
    expect(classifyBitableAction('开发刑侦线勘笔录生成的智能体演示POC')).toBeNull();
    expect(classifyBitableAction('可先绘制流程图并补充进度信息逐步完善')).toBeNull();
    expect(classifyBitableAction('加装生产数据实时展示的液晶屏看板')).toBeNull();
  });
});

describe('任务完成/任务型语句不抢走多维表格动作', () => {
  it('“将 多维表格设置为仅管理员可删除记录 和 修改小董管理后台，开放给 @陆世平 等成员使用 的任务标记为完成” → null', () => {
    const text =
      '将 多维表格设置为仅管理员可删除记录 和 修改小董管理后台，开放给 @陆世平 等成员使用 的任务标记为完成';
    expect(classifyBitableAction(text)).toBeNull();
  });

  it('“把多维表格设置为仅管理员可删除记录”是权限设置描述，不是初始化/优化指令 → null', () => {
    expect(classifyBitableAction('把多维表格设置为仅管理员可删除记录')).toBeNull();
  });

  it('含“创建/记录…任务”的语句交给任务链路 → null', () => {
    expect(classifyBitableAction('给@陆世平 创建多维表格只要管理员可删除记录任务')).toBeNull();
    expect(classifyBitableAction('帮我建个任务：优化多维表格，明天前完成')).toBeNull();
    expect(classifyBitableAction('完成任务 T-20261221-0001')).toBeNull();
  });
});

describe('正向用例保持：初始化与优化多维表格', () => {
  it.each<[string, 'bitable_init' | 'bitable_optimize']>([
    ['先帮我初始化 多维表格，让其变成经典项目管理的形式，支持多项目，每个任务一条记录', 'bitable_init'],
    ['给本群建一个多维表格', 'bitable_init'],
    ['初始化多维表格', 'bitable_init'],
    ['创建一个经典项目管理形式的多维表格', 'bitable_init'],
    ['生成一个项目管理多维表格', 'bitable_init'],
    ['创建任务表', 'bitable_init'],
    ['帮我优化 项目管理的多维表格，现在有点简陋', 'bitable_optimize'],
    ['帮我升级一下多维表格，加个看板和甘特图', 'bitable_optimize'],
    ['多维表格有点简陋', 'bitable_optimize'],
    ['给任务表加个字段', 'bitable_optimize'],
    ['加个看板', 'bitable_optimize'],
    ['看板太简陋了', 'bitable_optimize'],
  ])('%s → %s', (text, expected) => {
    expect(classifyBitableAction(text)).toBe(expected);
  });

  it('普通任务/查询请求不被误判', () => {
    expect(classifyBitableAction('帮我建个任务：完成发布，明天下午前')).toBeNull();
    expect(classifyBitableAction('本周进展怎么样？')).toBeNull();
    expect(classifyBitableAction('安排下午会议，你负责协调下大家')).toBeNull();
    expect(classifyBitableAction('多维表格的字段改一下')).toBeNull();
  });
});
