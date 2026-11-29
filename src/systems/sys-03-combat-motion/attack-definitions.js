// v10：起手點改成貼近護架的小幅蓄力（直拳微收、勾拳手肘外張、上勾拳先沉低），
// 肩膀固定後原本往上舉到鏡頭前的起手會擋住畫面。直拳終點瞄臉中線；勾拳多一個「外側、到頭部深度」的點，
// 從對手護架外側繞進來（舊版是穿過對手拳套才打到頭）。
export const attackDefinitions = {
    jab:{name:'直拳',duration:.76,hitAt:.49,contactWindow:[.42,.64],cost:5,damage:8,reach:2.95,zone:'head',bodyDominant:false,step:0,turn:0,guardBypass:0,presentation:{yaw:.012,roll:.008,lift:0,forearm:.08,wrist:.02},path:[[0,.33,-.16,-.62,0],[.20,.36,.04,-.60,-.05],[.56,.03,-.03,-1.98,0],[.76,.10,-.11,-1.60,0],[1,.33,-.16,-.62,0]]},
    hook:{name:'勾拳',duration:.90,hitAt:.57,contactWindow:[.50,.72],cost:8,damage:11,reach:2.40,zone:'head',bodyDominant:false,step:.08,turn:.12,guardBypass:.06,presentation:{yaw:.075,roll:.095,lift:0,forearm:.16,wrist:.14},path:[[0,.33,-.16,-.62,0],[.23,.60,.10,-.62,-.52],[.47,.60,.22,-1.30,.40],[.60,.05,.06,-1.76,.72],[.78,.14,-.10,-1.42,.24],[1,.33,-.16,-.62,0]]},
    upper:{name:'上勾拳',duration:.96,hitAt:.62,contactWindow:[.55,.77],cost:10,damage:13,reach:2.15,zone:'head',bodyDominant:false,step:.08,turn:.16,guardBypass:.10,presentation:{yaw:.025,roll:.035,lift:.052,forearm:-.12,wrist:.10},path:[[0,.33,-.16,-.62,0],[.24,.22,-.34,-.54,.16],[.61,.02,.38,-1.72,.34],[.80,.08,.08,-1.38,.14],[1,.33,-.16,-.62,0]]},
    spiral:{name:'螺旋切入',duration:1.16,hitAt:.75,contactWindow:[.68,.87],cost:14,damage:16,reach:3.28,zone:'head',bodyDominant:true,step:.82,turn:.68,guardBypass:.32,counterCheckAt:.34,presentation:{yaw:.11,roll:.075,lift:.018,forearm:.20,wrist:.13},path:[[0,.33,-.16,-.62,0],[.23,.28,-.04,-.56,-.18],[.51,-.12,.30,-1.12,.40],[.70,-.06,.16,-2.02,.50],[.83,-.02,.07,-1.70,.16],[1,.33,-.16,-.62,0]]},
    liver:{name:'肝臟突刺',duration:1.10,hitAt:.71,contactWindow:[.64,.83],cost:13,damage:15,reach:2.20,zone:'body',bodyDominant:true,step:.92,turn:.74,guardBypass:.42,presentation:{yaw:.065,roll:.045,lift:.065,forearm:-.08,wrist:.06},path:[[0,.33,-.16,-.62,0],[.24,.10,-.30,-.56,-.12],[.50,-.10,-.42,-.94,.22],[.74,-.02,-.53,-1.58,.20],[.86,-.02,-.34,-1.30,.08],[1,.33,-.16,-.62,0]]}
  };
