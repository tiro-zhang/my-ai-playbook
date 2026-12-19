# 同一模型显示名，为什么第二轮贵了 5.5 倍？

这是一次固定时点的脱敏账单。保留每笔金额、分单方式和镜头时长，替换了标识并重新排序。视频使用示例项目名演示归集，图片和音频故意不填项目，验证无法归属的费用会单列。案例金额和价格仅用于回归测试。

## 如何复查

1. 「已消耗」显示 29 笔，合计 4,038 分。「已返还」显示 0 笔。D3 拆为 118 + 22，H3 拆为 8 + 762，D5 和 I7 也各有拆分，共 24 个扣费任务。不能用任务 ID 去重扣款。
2. 两轮账单均显示 Seedance 2.5 VIP。画布上 D1–D5 使用 `star-video2.5-draft`，输出 854×480。H1–H5 使用 `star-video2.5`，输出 1920×1080。每个高清节点的 `seedanceFinal.sourceNodeId` 指回相应样片，`draftTaskId` 与样片的提供方任务 ID 一致。按相同目标时长比较，当前只读升级报价也与这五笔任务的历史实扣一致。
3. 样片合计 600 分，升级另收 3,300 分。两轮各 30 秒，分别为每秒 20 和 110 分。升级单价是样片的 5.5 倍。两个阶段合算每秒成片 130 分，成片仍为 30 秒。节省比例看分母，省去升级占视频总开销的 84.62%，占本次全部开销的 81.72%。
4. 视频 3,900 分，占总扣费 96.58%。图片 74 分，音乐 60 分，音效 3 分，旁白 1 分。用当时会员页面标注的 0.02 元/分折合 80.76 元。全账单有 138 分未在示例中归属项目。下次分析要重新读取账户单价。

## 脱敏输入

在 Skill 根目录运行 `python3 -B scripts/analyze_credits.py --check-example`。以下 JSON 是该检查的直接输入。

```json
{
  "yuan_per_credit": "0.02",
  "refunds_checked": true,
  "expected": {"charge_rows":29,"charge":4038,"refund_rows":0,"refund":0},
  "rows": [
    ["charge","D1",100],
    ["charge","D2",120],
    ["charge","D3",118],
    ["charge","D3",22],
    ["charge","D4",100],
    ["charge","D5",58],
    ["charge","D5",2],
    ["charge","D5",80],
    ["charge","H1",550],
    ["charge","H2",660],
    ["charge","H3",8],
    ["charge","H3",762],
    ["charge","H4",550],
    ["charge","H5",770],
    ["charge","I1",8],
    ["charge","I2",7],
    ["charge","I3",8],
    ["charge","I4",7],
    ["charge","I5",6],
    ["charge","I6",7],
    ["charge","I7",4],
    ["charge","I7",2],
    ["charge","I8",7],
    ["charge","I9",6],
    ["charge","I10",6],
    ["charge","I11",6],
    ["charge","M1",60],
    ["charge","A1",3],
    ["charge","N1",1]
  ],
  "tasks": {
    "D1": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"480p 样片","shot":"镜头01","seconds":5},
    "D2": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"480p 样片","shot":"镜头02","seconds":6},
    "D3": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"480p 样片","shot":"镜头03","seconds":7},
    "D4": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"480p 样片","shot":"镜头04","seconds":5},
    "D5": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"480p 样片","shot":"镜头05","seconds":7},
    "H1": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"1080p 升级","shot":"镜头01","seconds":5},
    "H2": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"1080p 升级","shot":"镜头02","seconds":6},
    "H3": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"1080p 升级","shot":"镜头03","seconds":7},
    "H4": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"1080p 升级","shot":"镜头04","seconds":5},
    "H5": {"category":"视频","model":"Seedance 2.5 VIP","project":"示例作品","stage":"1080p 升级","shot":"镜头05","seconds":7},
    "I1": {"category":"图片","model":"Seedream 5.5"},
    "I2": {"category":"图片","model":"Seedream 5.5"},
    "I3": {"category":"图片","model":"Seedream 5.5"},
    "I4": {"category":"图片","model":"Seedream 5.5"},
    "I5": {"category":"图片","model":"Seedream 5.5"},
    "I6": {"category":"图片","model":"Seedream 5.5"},
    "I7": {"category":"图片","model":"Seedream 5.5"},
    "I8": {"category":"图片","model":"Seedream 5.5"},
    "I9": {"category":"图片","model":"Seedream 5.5"},
    "I10": {"category":"图片","model":"Seedream 5.5"},
    "I11": {"category":"图片","model":"Seedream 5.5"},
    "M1": {"category":"音乐","model":"Eleven Music V3"},
    "A1": {"category":"音效","model":"Seed Audio 1.5"},
    "N1": {"category":"旁白","model":"Minimax-speech-2.8-hd"}
  }
}
```
