# 評測工具

都在雲端的無頭瀏覽器裡跑（軟體繪圖），不是真機。跑之前：

```bash
npm i three@0.180.0 playwright      # 第一次
export THREE_LOCAL_DIR=$PWD/node_modules/three   # 用本機的 three，不連 CDN
```

| 檔案 | 做什麼 | 怎麼跑 |
|---|---|---|
| `runtime-browser-simulation.mjs` | 回歸測試：精準的機器輸入，檢查規則有沒有壞（129 項） | `node scripts/runtime-browser-simulation.mjs` |
| `human.mjs` | **真人模擬評測**：有反應時間、手抖、兩手不同步、滑不準、放開晚的「人」來操作 | 見下 |
| `human-all.sh` + `human-report.py` | 三種玩家全跑一輪並彙整 | `scripts/human-all.sh out 20 2 && python3 scripts/human-report.py out` |
| `devices.mjs` | 十種螢幕尺寸拍照，檢查版面 | `node scripts/devices.mjs` |
| `compat.mjs` | 瀏海安全區、無震動裝置、平板教學 | `node scripts/compat.mjs` |
| `bench.mjs` | 精準機器人打整場，量難度 | `node scripts/bench.mjs easy counter 3` |

## 真人模擬評測（human.mjs）

```bash
node scripts/human.mjs <novice|average|skilled> <gestures|gyro|lessons|match> [次數]
```

- `gestures`：人想做某個動作 20 次，遊戲認對幾次（直拳、勾拳、上勾拳、不想出拳時有沒有誤出拳；另含拇指閃身／下潛，那是**收不到感應時的備援**，不是主要操作）。
  v21 起也測走路：兩指同向慢拖四個方向會不會走、往回拉停不停、單指拖高低護架會不會誤走、兩指滑進移動區快走、滑出去有沒有回護架、之後能不能出拳、按著不動 20 秒飄多遠。
- `gyro`：**主要操作**。歪手機閃身／下潛、拿著不動會不會誤觸發、握姿慢慢歪掉 8° 之後還靈不靈。
- `lessons`：照教學畫面的指示做，每一課過不過得去、花幾秒、被打幾下（v21 起含「走位」「走近再打」）。
- `match`：歪手機閃 → 看到破綻 → 反擊，打完整場（預設）。`STRAT=block` 改成只擋不閃的對照組（v22 起應該贏不了）。`OPP=jabber`／`OPP=slugger` 換對手（v24 起輸出多了 `finishers` 重擊命中數、`finTried` 重擊出手數、`rushed` 甩太急次數、`kinds` 各種拳命中數；`TL=1` 會附上事件時間軸）。

要拿別的版本對照：把那一版的 `index.html` 放到另一個資料夾，設 `FIGHT_ROOT=<資料夾>`、`SEED` 相同再跑，兩邊會做一模一樣的動作。

三種玩家的誤差參數在檔案最上面的 `PROFILES`（反應時間、兩手不同步、滑動距離與時間、方向誤差、放開延遲、歪手機角度…）。
數值是依一般動作控制常識設的**假設**，還沒用真人資料校正；真機紀錄拿到後應該回頭對照修正。

**規則：改了輸入判定或教學，要先跑這個再交付。** 回歸測試只證明規則沒壞，證明不了人做得出來。
（v18 的回歸測試幾乎全過，但新手模型在簡單難度有 65% 想出的拳沒出來，「閃過反擊」拇指模式三種玩家都過不了。）

已知不穩定的回歸項目（v17 原版就會時過時不過，與畫面取樣時機有關）：「高護架：…手露出 ≥ 50%」、「S2：衝擊瞬間前腳膝…」。

**評測的限制（v19 犯過的錯）**：雲端模擬預設關陀螺儀，所以很容易把力氣花在拇指備援上。閃身、下潛的結論要以 `gyro` 那組為準；任何要改企劃書數值或規則的建議，先列出來給擁有者決定，不直接改預設值。

- v26：`STRAT=mash` ＝完全不看對手、左右手一直甩的對照打法（用來確認亂打贏不了）；對打輸出多了 `score`（回合比數）與 `rounds`（每回合勝負、秒數、出拳、打中、耐力上限、對手體能）。一場最多 3 回合，逾時上限 330 秒。
