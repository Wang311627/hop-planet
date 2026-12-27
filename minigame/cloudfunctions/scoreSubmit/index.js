var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// cloudfunctions/scoreSubmit/index.js
var index_exports = {};
__export(index_exports, {
  main: () => main2
});
module.exports = __toCommonJS(index_exports);

// src/auth.js
var import_node_crypto = require("node:crypto");

// src/errors.js
var ERROR_CODES = {
  1001: "\u53C2\u6570\u7F3A\u5931\u6216\u975E\u6CD5",
  1002: "\u672A\u767B\u5F55\u6216\u767B\u5F55\u6001\u5931\u6548",
  1003: "\u767B\u5F55\u7B7E\u540D\u6821\u9A8C\u5931\u8D25",
  1004: "\u5BA2\u6237\u7AEF\u7248\u672C\u8FC7\u4F4E\uFF0C\u8BF7\u66F4\u65B0",
  2001: "\u914D\u7F6E\u7248\u672C\u4E0D\u5B58\u5728\u6216\u4E0D\u652F\u6301",
  2002: "\u5B58\u6863\u4E0D\u5B58\u5728",
  2003: "\u5B58\u6863\u7248\u672C\u51B2\u7A81\uFF0C\u8BF7\u5148\u62C9\u53D6",
  2004: "\u91D1\u5E01\u6216\u9053\u5177\u4E0D\u8DB3",
  3001: "\u5E7F\u544A\u51ED\u8BC1\u6821\u9A8C\u5931\u8D25",
  3002: "\u5E7F\u544A nonce \u91CD\u590D",
  3003: "\u5E7F\u544A\u6B21\u6570\u5DF2\u8FBE\u4E0A\u9650",
  3004: "\u5E7F\u544A\u573A\u666F\u975E\u6CD5",
  3005: "\u64CD\u4F5C\u8FC7\u4E8E\u9891\u7E41\uFF08\u6700\u5C0F\u95F4\u9694\u672A\u5230\u6216\u989D\u5EA6\u4E0D\u8DB3\uFF09",
  4001: "\u6BCF\u65E5\u6311\u6218\u6B21\u6570\u5DF2\u7528\u5C3D",
  4002: "\u5206\u6570\u4E0E\u5C42\u6570/\u65F6\u957F\u4E0D\u5339\u914D",
  4003: "runId \u91CD\u590D\u63D0\u4EA4",
  4004: "seed \u7F3A\u5931\u6216\u975E\u6CD5",
  4005: "\u590D\u6D3B\u95E8\u69DB\u672A\u8FBE\u6807",
  4006: "trace \u7F3A\u5931\u6216\u957F\u5EA6\u4E0E layers \u4E0D\u7B26",
  4007: "\u56DE\u653E\u7ED3\u679C\u4E0E\u7533\u62A5\u5206\u6570\u4E0D\u7B26",
  4008: "seed \u4E0E\u5F53\u65E5\u4E0D\u5339\u914D",
  4009: "\u6BCF\u65E5\u6311\u6218\u52A0\u6B21\u6570\u5DF2\u7528\u5C3D",
  5001: "\u670D\u52A1\u5185\u90E8\u9519\u8BEF",
  5002: "\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5"
};
function ok(data = {}) {
  return { code: 0, message: "ok", data };
}
function fail(code, extra = {}) {
  return {
    code,
    message: ERROR_CODES[code] ?? "\u672A\u77E5\u9519\u8BEF",
    data: extra
  };
}
var ERROR_CODE_LIST = Object.keys(ERROR_CODES).map(Number);
var ERROR_CODE_COUNT = ERROR_CODE_LIST.length;

// ../shared/config.generated.js
var CONFIG = { "tb_global": { "T_MAX_CHARGE_MS": { "param_key": "T_MAX_CHARGE_MS", "value": 1e3, "unit": "ms", "desc": "\u6EE1\u84C4\u529B\u65F6\u957F \u8D85\u8FC7\u540E\u4E0D\u518D\u589E\u957F" }, "VX_MIN": { "param_key": "VX_MIN", "value": 200, "unit": "px/s", "desc": "0% \u84C4\u529B\u65F6\u7684\u6C34\u5E73\u901F\u5EA6" }, "VX_MAX": { "param_key": "VX_MAX", "value": 1400, "unit": "px/s", "desc": "100% \u84C4\u529B\u65F6\u7684\u6C34\u5E73\u901F\u5EA6" }, "CHARGE_CURVE_EXP": { "param_key": "CHARGE_CURVE_EXP", "value": 1.2, "unit": "-", "desc": "power=(t/T_MAX)^exp" }, "T_AIR_MS": { "param_key": "T_AIR_MS", "value": 700, "unit": "ms", "desc": "\u56FA\u5B9A\u6EDE\u7A7A\u65F6\u95F4 \u4E0E\u8DDD\u79BB\u65E0\u5173" }, "GRAVITY": { "param_key": "GRAVITY", "value": 2400, "unit": "px/s^2", "desc": "\u91CD\u529B\u52A0\u901F\u5EA6" }, "VY0": { "param_key": "VY0", "value": 840, "unit": "px/s", "desc": "\u8D77\u8DF3\u5782\u76F4\u521D\u901F \u5CF0\u503C\u9AD8\u5EA6 147px" }, "CHAR_W": { "param_key": "CHAR_W", "value": 96, "unit": "px", "desc": "\u89D2\u8272\u76F4\u5F84 \u8BBE\u8BA1\u5206\u8FA8\u7387 750x1334" }, "PLATFORM_W_BASE": { "param_key": "PLATFORM_W_BASE", "value": 240, "unit": "px", "desc": "\u57FA\u51C6\u5E73\u53F0\u5BBD\u5EA6" }, "PLATFORM_W_MIN": { "param_key": "PLATFORM_W_MIN", "value": 120, "unit": "px", "desc": "\u5E73\u53F0\u5BBD\u5EA6\u4E0B\u9650" }, "PERFECT_BAND_PX": { "param_key": "PERFECT_BAND_PX", "value": 46, "unit": "px", "desc": "Perfect \u5224\u5B9A\u534A\u5BBD" }, "SNAP_TOL_PX": { "param_key": "SNAP_TOL_PX", "value": 8, "unit": "px", "desc": "\u51FA\u754C\u5438\u9644\u5BB9\u5DEE" }, "LAND_FORGIVE_PX": { "param_key": "LAND_FORGIVE_PX", "value": 6, "unit": "px", "desc": "\u5224\u5B9A\u89C6\u89C9\u5BB9\u9519" }, "GAP_MIN": { "param_key": "GAP_MIN", "value": 200, "unit": "px", "desc": "\u76F8\u90BB\u5E73\u53F0\u4E2D\u5FC3\u8DDD\u4E0B\u9650" }, "GAP_MAX": { "param_key": "GAP_MAX", "value": 860, "unit": "px", "desc": "\u76F8\u90BB\u5E73\u53F0\u4E2D\u5FC3\u8DDD\u4E0A\u9650 \u7406\u8BBA\u6700\u5927\u8DF3\u8DC3 980px" }, "CHARGE_DEADZONE_MS": { "param_key": "CHARGE_DEADZONE_MS", "value": 30, "unit": "ms", "desc": "\u5C0F\u4E8E\u6B64\u503C\u677E\u624B\u89C6\u4E3A\u8BEF\u89E6 \u4E0D\u8DF3" }, "SCORE_PER_LAYER": { "param_key": "SCORE_PER_LAYER", "value": 10, "unit": "\u5206", "desc": "\u6BCF\u5C42\u5E95\u5206" }, "PERFECT_SCORE_R": { "param_key": "PERFECT_SCORE_R", "value": 10, "unit": "\u5206", "desc": "Perfect \u5956\u52B1 = R x \u5F53\u524D\u500D\u7387 1x=10 5x=50" }, "COMBO_CAP": { "param_key": "COMBO_CAP", "value": 5, "unit": "x", "desc": "\u8FDE\u51FB\u500D\u7387\u4E0A\u9650" }, "RISK_NO_PENALTY": { "param_key": "RISK_NO_PENALTY", "value": 1, "unit": "bool", "desc": "\u9669 \u6863\u4EC5\u89C6\u89C9\u8B66\u793A \u4E0D\u6263\u5206\u4E0D\u51CF\u901F" }, "REVIVE_KEEP_SCORE": { "param_key": "REVIVE_KEEP_SCORE", "value": 1, "unit": "bool", "desc": "\u590D\u6D3B\u540E\u4FDD\u7559\u5206\u6570 Combo \u5F52 1" }, "REVIVE_PER_GAME": { "param_key": "REVIVE_PER_GAME", "value": 1, "unit": "\u6B21", "desc": "\u5355\u5C40\u6700\u591A\u590D\u6D3B\u6B21\u6570" }, "REVIVE_TICKET_DAILY_MAX": { "param_key": "REVIVE_TICKET_DAILY_MAX", "value": 1, "unit": "\u6B21", "desc": "\u590D\u6D3B\u5238\u6BCF\u65E5\u66FF\u4EE3\u5E7F\u544A\u4E0A\u9650 \u5176\u4F59\u5FC5\u987B\u770B\u5E7F\u544A" }, "DAILY_ATTEMPTS_FREE": { "param_key": "DAILY_ATTEMPTS_FREE", "value": 3, "unit": "\u6B21", "desc": "\u6BCF\u65E5\u6311\u6218\u514D\u8D39\u6B21\u6570" }, "DAILY_RANK_REWARD_ENABLED": { "param_key": "DAILY_RANK_REWARD_ENABLED", "value": 1, "unit": "bool", "desc": "\u6BCF\u65E5\u6311\u6218\u524D100\u540D\u53D1\u91D1\u5E01" }, "DAILY_RANK_REWARD_TOPK": { "param_key": "DAILY_RANK_REWARD_TOPK", "value": 100, "unit": "\u540D", "desc": "\u53D1\u5956\u540D\u6B21\u8303\u56F4" }, "DAILY_RANK_IN_COIN_CAP": { "param_key": "DAILY_RANK_IN_COIN_CAP", "value": 1, "unit": "bool", "desc": "\u6392\u540D\u5956\u52B1\u8BA1\u5165\u6BCF\u65E51200\u91D1\u5E01\u4E0A\u9650" }, "DAILY_RESET_HOUR": { "param_key": "DAILY_RESET_HOUR", "value": 0, "unit": "\u70B9", "desc": "\u6BCF\u65E5\u5237\u65B0 Asia/Shanghai" }, "INPUT_LOG_MAX_BYTES": { "param_key": "INPUT_LOG_MAX_BYTES", "value": 1024, "unit": "\u5B57\u8282", "desc": "\u5355\u6761\u8F93\u5165\u65E5\u5FD7\u4E0A\u9650 \u8D85\u51FA\u622A\u65AD\u4E3A\u62BD\u6837\u6821\u9A8C" }, "MVP_PLATFORM_TYPES": { "param_key": "MVP_PLATFORM_TYPES", "value": "normal|narrow|fragile|milestone", "unit": "-", "desc": "MVP \u542F\u7528\u7684\u5E73\u53F0\u7C7B\u578B" }, "MOVE_PLATFORM_RANGE": { "param_key": "MOVE_PLATFORM_RANGE", "value": 120, "unit": "px", "desc": "[V1.1] \u79FB\u52A8\u5E73\u53F0\u5F80\u8FD4\u534A\u5F84" }, "MOVE_PLATFORM_PERIOD": { "param_key": "MOVE_PLATFORM_PERIOD", "value": 2.4, "unit": "s", "desc": "[V1.1] \u79FB\u52A8\u5E73\u53F0\u5F80\u8FD4\u5468\u671F" }, "FRAGILE_DELAY_MS": { "param_key": "FRAGILE_DELAY_MS", "value": 800, "unit": "ms", "desc": "\u6613\u788E\u5E73\u53F0\u788E\u88C2\u5EF6\u8FDF \u4ECE\u843D\u5730\u5224\u5B9A\u5E27\u5F00\u59CB\u8BA1\u65F6" }, "FRAGILE_GAP_CLAMP_ENABLED": { "param_key": "FRAGILE_GAP_CLAMP_ENABLED", "value": 1, "unit": "bool", "desc": "\u79BB\u5F00\u6613\u788E\u5E73\u53F0\u7684\u90A3\u4E00\u8DF3\u5FC5\u987B\u5939\u8DDD \u5426\u5219\u6570\u5B66\u4E0D\u53EF\u5B8C\u6210" }, "FRAGILE_REACT_ASSUME_MS": { "param_key": "FRAGILE_REACT_ASSUME_MS", "value": 150, "unit": "ms", "desc": "\u65F6\u95F4\u9884\u7B97\u4E2D\u7684\u73A9\u5BB6\u53CD\u5E94\u5047\u8BBE" }, "FRAGILE_RELEASE_LATENCY_MS": { "param_key": "FRAGILE_RELEASE_LATENCY_MS", "value": 50, "unit": "ms", "desc": "\u65F6\u95F4\u9884\u7B97\u4E2D\u7684\u677E\u624B\u5224\u5B9A\u5EF6\u8FDF" }, "FRAGILE_DESIGN_MARGIN_MS": { "param_key": "FRAGILE_DESIGN_MARGIN_MS", "value": 120, "unit": "ms", "desc": "\u65F6\u95F4\u9884\u7B97\u4E2D\u7684\u8BBE\u8BA1\u4F59\u91CF" }, "ICE_SLIP_LOCK_MS": { "param_key": "ICE_SLIP_LOCK_MS", "value": 150, "unit": "ms", "desc": "\u51B0\u6676\u661F\u843D\u5730\u64CD\u4F5C\u9501\u5B9A" }, "BOUNCE_FACTOR": { "param_key": "BOUNCE_FACTOR", "value": 1.4, "unit": "x", "desc": "[V1.1] \u5F39\u6027\u5E73\u53F0\u8DDD\u79BB\u7CFB\u6570" } }, "tb_planet": [{ "planet_id": "P01", "name": "\u82D4\u539F\u661F", "layer_min": 1, "layer_max": 10, "gravity_mul": 1, "airtime_mul": 1, "gap_base_px": 300, "gap_jitter_px": 60, "gap_growth_per_layer": 0.05, "width_mul": 1, "fragile_gap_max_px": 480, "theme_color": "#3FBF8F", "special_rule": "\u65E0\u89C4\u5219\u4FEE\u6B63 \u6559\u5B66\u533A", "art_note": "\u9752\u7EFF\u6E10\u53D8 \u5706\u6DA6\u77F3\u53F0" }, { "planet_id": "P02", "name": "\u7194\u5CA9\u661F", "layer_min": 11, "layer_max": 20, "gravity_mul": 1, "airtime_mul": 1, "gap_base_px": 340, "gap_jitter_px": 70, "gap_growth_per_layer": 0.045, "width_mul": 1, "fragile_gap_max_px": 480, "theme_color": "#E8663C", "special_rule": "\u95F4\u8DDD\u57FA\u51C6 +13%", "art_note": "\u6A59\u7EA2 \u5CA9\u677F\u5E26\u88C2\u7EB9" }, { "planet_id": "P03", "name": "\u6DF1\u6D77\u661F", "layer_min": 21, "layer_max": 30, "gravity_mul": 0.8, "airtime_mul": 1.25, "gap_base_px": 380, "gap_jitter_px": 60, "gap_growth_per_layer": 0.05, "width_mul": 1.05, "fragile_gap_max_px": 600, "theme_color": "#2A6FD6", "special_rule": "\u4F4E\u91CD\u529B \u6EDE\u7A7A x1.25 \u9700\u91CD\u65B0\u6821\u51C6\u529B\u5EA6", "art_note": "\u6DF1\u84DD \u6C14\u6CE1\u5C3E\u8FF9" }, { "planet_id": "P04", "name": "\u9713\u8679\u661F", "layer_min": 31, "layer_max": 40, "gravity_mul": 1, "airtime_mul": 1, "gap_base_px": 370, "gap_jitter_px": 75, "gap_growth_per_layer": 0.055, "width_mul": 0.95, "fragile_gap_max_px": 480, "theme_color": "#B14FE0", "special_rule": "\u6613\u788E\u5E73\u53F0\u6743\u91CD x1.8", "art_note": "\u7D2B\u7C89 \u9713\u8679\u63CF\u8FB9" }, { "planet_id": "P05", "name": "\u51B0\u6676\u661F", "layer_min": 41, "layer_max": 50, "gravity_mul": 1, "airtime_mul": 1, "gap_base_px": 390, "gap_jitter_px": 70, "gap_growth_per_layer": 0.055, "width_mul": 1, "fragile_gap_max_px": 360, "theme_color": "#5FCBE8", "special_rule": "\u843D\u5730\u9501\u5B9A 150ms \u6253\u6ED1\u611F", "art_note": "\u51B0\u84DD \u534A\u900F\u660E\u68F1\u9762" }, { "planet_id": "P06", "name": "\u865A\u7A7A\u661F", "layer_min": 51, "layer_max": 999, "gravity_mul": 1, "airtime_mul": 1, "gap_base_px": 430, "gap_jitter_px": 70, "gap_growth_per_layer": 0.06, "width_mul": 0.95, "fragile_gap_max_px": 480, "theme_color": "#2B2B33", "special_rule": "\u5E73\u53F0\u5916\u7F18\u6E10\u9690 \u53EA\u663E\u793A\u4E2D\u5FC3 60%", "art_note": "\u9ED1\u767D \u661F\u5C18\u7C92\u5B50" }], "tb_platform": [{ "type_id": "normal", "name": "\u666E\u901A\u5E73\u53F0", "width_mul": 1, "param_a": 0, "param_b": 0, "param_c": 0, "score_bonus": 0, "coin_bonus": 0, "spawn_from_layer": 1, "mvp_enabled": 1, "color_hint": "\u4E3B\u9898\u8272", "desc": "\u9759\u6B62 \u57FA\u51C6\u5BBD\u5EA6" }, { "type_id": "narrow", "name": "\u7A84\u5E73\u53F0", "width_mul": 0.55, "param_a": 0, "param_b": 0, "param_c": 0, "score_bonus": 5, "coin_bonus": 2, "spawn_from_layer": 8, "mvp_enabled": 1, "color_hint": "\u4E3B\u9898\u8272\u504F\u4EAE", "desc": "\u5BBD\u5EA6 55% \u843D\u70B9\u5BB9\u9519\u51CF\u534A" }, { "type_id": "fragile", "name": "\u6613\u788E\u5E73\u53F0", "width_mul": 1, "param_a": 800, "param_b": 300, "param_c": 0, "score_bonus": 15, "coin_bonus": 8, "spawn_from_layer": 18, "mvp_enabled": 1, "color_hint": "\u4E3B\u9898\u8272\u5E26\u88C2\u7EB9", "desc": "param_a \u788E\u88C2\u5EF6\u8FDFms param_b \u6296\u52A8\u9884\u544Ams" }, { "type_id": "milestone", "name": "\u91CC\u7A0B\u7891\u5E73\u53F0", "width_mul": 1.2, "param_a": 0, "param_b": 0, "param_c": 0, "score_bonus": 50, "coin_bonus": 30, "spawn_from_layer": 5, "mvp_enabled": 1, "color_hint": "#FFD75F \u91D1\u8272", "desc": "\u6BCF 5 \u5C42\u5F3A\u5236\u751F\u6210 \u91D1\u8272\u63CF\u8FB9 \u5598\u606F\u70B9" }, { "type_id": "moving", "name": "\u79FB\u52A8\u5E73\u53F0", "width_mul": 0.8, "param_a": 120, "param_b": 2.4, "param_c": 0, "score_bonus": 10, "coin_bonus": 5, "spawn_from_layer": 15, "mvp_enabled": 0, "color_hint": "\u4E3B\u9898\u8272\u63CF\u8FB9", "desc": "[V1.1] param_a \u5F80\u8FD4\u534A\u5F84 param_b \u5468\u671F" }, { "type_id": "bounce", "name": "\u5F39\u6027\u5E73\u53F0", "width_mul": 1, "param_a": 1.4, "param_b": 0, "param_c": 0, "score_bonus": 20, "coin_bonus": 10, "spawn_from_layer": 30, "mvp_enabled": 0, "color_hint": "\u4E3B\u9898\u8272\u9AD8\u5149", "desc": "[V1.1] param_a \u8DDD\u79BB\u7CFB\u6570" }], "tb_difficulty": [{ "band_id": "B01", "layer_min": 1, "layer_max": 3, "normal_w": 100, "narrow_w": 0, "fragile_w": 0, "gap_scale": 0.85, "width_scale": 1.15, "perfect_band_mul": 1.4, "breather_every": 0, "hard_streak_limit": 0, "difficulty_index": 1, "note": "\u6559\u5B66 \u524D3\u8DF3\u5FC5\u666E\u901A \u95F4\u8DDD\u7F29\u77ED" }, { "band_id": "B02", "layer_min": 4, "layer_max": 7, "normal_w": 100, "narrow_w": 0, "fragile_w": 0, "gap_scale": 0.95, "width_scale": 1.05, "perfect_band_mul": 1.2, "breather_every": 0, "hard_streak_limit": 0, "difficulty_index": 2, "note": "\u7EAF\u666E\u901A \u5EFA\u7ACB\u8282\u594F" }, { "band_id": "B03", "layer_min": 8, "layer_max": 10, "normal_w": 78, "narrow_w": 22, "fragile_w": 0, "gap_scale": 1, "width_scale": 1, "perfect_band_mul": 1, "breather_every": 0, "hard_streak_limit": 0, "difficulty_index": 3, "note": "\u7B2C8\u5C42\u9996\u6B21\u7A84\u5E73\u53F0" }, { "band_id": "B04", "layer_min": 11, "layer_max": 17, "normal_w": 70, "narrow_w": 30, "fragile_w": 0, "gap_scale": 1, "width_scale": 1, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 4, "note": "\u7B2C11\u5C42\u9996\u6B21\u661F\u7403\u5207\u6362 \u7A84\u5E73\u53F0\u5BC6\u5EA6\u4E0A\u5347" }, { "band_id": "B05", "layer_min": 18, "layer_max": 20, "normal_w": 60, "narrow_w": 30, "fragile_w": 10, "gap_scale": 1.02, "width_scale": 1, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 5, "note": "\u7B2C18\u5C42\u9996\u6B21\u6613\u788E\u5E73\u53F0" }, { "band_id": "B06", "layer_min": 21, "layer_max": 25, "normal_w": 55, "narrow_w": 28, "fragile_w": 17, "gap_scale": 1, "width_scale": 1, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 5, "note": "\u4F4E\u91CD\u529B\u533A \u6613\u788E\u6BD4\u4F8B\u4E0A\u5347" }, { "band_id": "B07", "layer_min": 26, "layer_max": 30, "normal_w": 48, "narrow_w": 30, "fragile_w": 22, "gap_scale": 1.05, "width_scale": 0.98, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 6, "note": "\u7A84+\u6613\u788E \u4EA4\u66FF" }, { "band_id": "B08", "layer_min": 31, "layer_max": 35, "normal_w": 45, "narrow_w": 28, "fragile_w": 27, "gap_scale": 1.05, "width_scale": 0.98, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 7, "note": "\u9713\u8679\u533A \u6613\u788E\u9AD8\u53D1" }, { "band_id": "B09", "layer_min": 36, "layer_max": 40, "normal_w": 40, "narrow_w": 30, "fragile_w": 30, "gap_scale": 1.1, "width_scale": 0.96, "perfect_band_mul": 1, "breather_every": 5, "hard_streak_limit": 3, "difficulty_index": 8, "note": "\u6613\u788E 30% \u9AD8\u538B\u6BB5" }, { "band_id": "B10", "layer_min": 41, "layer_max": 45, "normal_w": 42, "narrow_w": 28, "fragile_w": 30, "gap_scale": 1, "width_scale": 1, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 7, "note": "\u51B0\u6676\u533A \u6253\u6ED1\u611F \u96BE\u5EA6\u56DE\u8C03" }, { "band_id": "B11", "layer_min": 46, "layer_max": 50, "normal_w": 38, "narrow_w": 28, "fragile_w": 34, "gap_scale": 1.05, "width_scale": 0.98, "perfect_band_mul": 1, "breather_every": 4, "hard_streak_limit": 3, "difficulty_index": 8, "note": "\u6613\u788E 34% \u6781\u9650\u6BB5" }, { "band_id": "B12", "layer_min": 51, "layer_max": 60, "normal_w": 34, "narrow_w": 30, "fragile_w": 36, "gap_scale": 1.05, "width_scale": 0.96, "perfect_band_mul": 0.95, "breather_every": 5, "hard_streak_limit": 3, "difficulty_index": 9, "note": "\u865A\u7A7A\u533A \u6E10\u9690 \u5224\u5B9A\u6536\u7A84" }, { "band_id": "B13", "layer_min": 61, "layer_max": 999, "normal_w": 30, "narrow_w": 30, "fragile_w": 40, "gap_scale": 1.12, "width_scale": 0.94, "perfect_band_mul": 0.95, "breather_every": 5, "hard_streak_limit": 3, "difficulty_index": 10, "note": "\u957F\u8DD1\u533A \u95F4\u8DDD\u6301\u7EED\u589E\u957F" }], "tb_combo": [{ "perfect_streak": 1, "multiplier": 1, "perfect_score": 10, "ui_color": "#FFFFFF", "sfx_pitch": 1, "screen_effect": "\u65E0" }, { "perfect_streak": 2, "multiplier": 1.3, "perfect_score": 13, "ui_color": "#B9F0D0", "sfx_pitch": 1.06, "screen_effect": "\u8F7B\u9707\u52A8 1 \u7EA7" }, { "perfect_streak": 3, "multiplier": 1.6, "perfect_score": 16, "ui_color": "#8FE3B4", "sfx_pitch": 1.12, "screen_effect": "\u8F7B\u9707\u52A8 1 \u7EA7 + \u5149\u6655" }, { "perfect_streak": 4, "multiplier": 2, "perfect_score": 20, "ui_color": "#5FD08A", "sfx_pitch": 1.18, "screen_effect": "\u9707\u52A8 2 \u7EA7 + \u661F\u8292\u7C92\u5B50" }, { "perfect_streak": 5, "multiplier": 2.5, "perfect_score": 25, "ui_color": "#FFD75F", "sfx_pitch": 1.24, "screen_effect": "\u9707\u52A8 2 \u7EA7 + \u6570\u5B57\u5F39\u5B57" }, { "perfect_streak": 6, "multiplier": 3, "perfect_score": 30, "ui_color": "#FFB03A", "sfx_pitch": 1.3, "screen_effect": "\u9707\u52A8 2 \u7EA7 + \u77ED\u4FC3\u95EA\u767D" }, { "perfect_streak": 7, "multiplier": 4, "perfect_score": 40, "ui_color": "#FF7A3A", "sfx_pitch": 1.36, "screen_effect": "\u9707\u52A8 3 \u7EA7 + \u80CC\u666F\u8109\u51B2" }, { "perfect_streak": 8, "multiplier": 5, "perfect_score": 50, "ui_color": "#FF4D4D", "sfx_pitch": 1.42, "screen_effect": "\u9707\u52A8 3 \u7EA7 + \u5168\u5C4F\u8F7B\u95EA" }], "tb_score": { "SCORE_PER_LAYER": { "rule_key": "SCORE_PER_LAYER", "value": 10, "unit": "\u5206", "desc": "\u6BCF\u901A\u8FC7\u4E00\u5C42\u5E95\u5206" }, "PERFECT_SCORE_R": { "rule_key": "PERFECT_SCORE_R", "value": 10, "unit": "\u5206", "desc": "Perfect \u5956\u52B1 = R x \u5F53\u524D\u500D\u7387 1x=10 5x=50" }, "PERFECT_LAYER_TOTAL_1X": { "rule_key": "PERFECT_LAYER_TOTAL_1X", "value": 20, "unit": "\u5206", "desc": "1x \u65F6\u4E00\u6B21\u5B8C\u7F8E\u5C42\u5408\u8BA1 10+10" }, "PERFECT_LAYER_TOTAL_5X": { "rule_key": "PERFECT_LAYER_TOTAL_5X", "value": 60, "unit": "\u5206", "desc": "5x \u65F6\u4E00\u6B21\u5B8C\u7F8E\u5C42\u5408\u8BA1 10+50" }, "RISK_NO_PENALTY": { "rule_key": "RISK_NO_PENALTY", "value": 1, "unit": "bool", "desc": "\u9669 \u6863\u4EC5\u89C6\u89C9\u8B66\u793A \u4E0D\u6263\u5206\u4E0D\u51CF\u901F" }, "MILESTONE_SCORE": { "rule_key": "MILESTONE_SCORE", "value": 50, "unit": "\u5206", "desc": "\u6BCF 5 \u5C42\u91CC\u7A0B\u7891\u989D\u5916\u5206" }, "COIN_PER_LAYER": { "rule_key": "COIN_PER_LAYER", "value": 2, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u5C42\u91D1\u5E01" }, "COIN_PER_PERFECT": { "rule_key": "COIN_PER_PERFECT", "value": 10, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u6B21 Perfect" }, "COIN_PER_GAME_CAP": { "rule_key": "COIN_PER_GAME_CAP", "value": 400, "unit": "\u91D1\u5E01", "desc": "\u5355\u5C40\u91D1\u5E01\u4E0A\u9650" }, "COIN_DAILY_CAP": { "rule_key": "COIN_DAILY_CAP", "value": 1200, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u65E5\u91D1\u5E01\u4E0A\u9650 \u542B\u6392\u540D\u5956\u52B1 \u4E0D\u542B\u5E7F\u544A\u5956\u52B1" }, "DAILY_RANK_REWARD_1": { "rule_key": "DAILY_RANK_REWARD_1", "value": 300, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u65E5\u6311\u6218\u7B2C 1 \u540D" }, "DAILY_RANK_REWARD_2_10": { "rule_key": "DAILY_RANK_REWARD_2_10", "value": 200, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u65E5\u6311\u6218 2-10 \u540D" }, "DAILY_RANK_REWARD_11_50": { "rule_key": "DAILY_RANK_REWARD_11_50", "value": 150, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u65E5\u6311\u6218 11-50 \u540D" }, "DAILY_RANK_REWARD_51_100": { "rule_key": "DAILY_RANK_REWARD_51_100", "value": 100, "unit": "\u91D1\u5E01", "desc": "\u6BCF\u65E5\u6311\u6218 51-100 \u540D" }, "DAILY_RANK_IN_COIN_CAP": { "rule_key": "DAILY_RANK_IN_COIN_CAP", "value": 1, "unit": "bool", "desc": "\u6392\u540D\u5956\u52B1\u8BA1\u5165\u6BCF\u65E5 1200 \u4E0A\u9650" }, "SCORE_REVIVE_KEEP": { "rule_key": "SCORE_REVIVE_KEEP", "value": 1, "unit": "bool", "desc": "\u590D\u6D3B\u4FDD\u7559\u5206\u6570" }, "COMBO_RESET_ON_REVIVE": { "rule_key": "COMBO_RESET_ON_REVIVE", "value": 1, "unit": "bool", "desc": "\u590D\u6D3B\u540E Combo \u5F52 1" } }, "tb_rhythm": [{ "band": "\u70ED\u8EAB", "layer_min": 1, "layer_max": 10, "avg_sec_per_jump": 1.75, "cumulative_sec_mid": 17.5, "survival_rate_to_band_end": 95, "difficulty_index": 1, "player_emotion": "\u653E\u677E \u5EFA\u7ACB\u4FE1\u5FC3", "design_event": "\u7B2C2\u8DF3\u5FC5\u51FAPerfect \u7B2C5\u5C42\u9996\u4E2A\u91D1\u8272\u91CC\u7A0B\u7891 \u7B2C8\u5C42\u9996\u7A84\u5E73\u53F0" }, { "band": "\u4E0A\u624B", "layer_min": 11, "layer_max": 20, "avg_sec_per_jump": 1.75, "cumulative_sec_mid": 35, "survival_rate_to_band_end": 85, "difficulty_index": 3, "player_emotion": "\u4E13\u6CE8 \u6709\u8282\u594F\u611F", "design_event": "\u7B2C11\u5C42\u9996\u6B21\u661F\u7403\u5207\u6362 \u7B2C18\u5C42\u9996\u6B21\u6613\u788E\u5E73\u53F0" }, { "band": "\u62C9\u626F", "layer_min": 21, "layer_max": 30, "avg_sec_per_jump": 1.75, "cumulative_sec_mid": 52.5, "survival_rate_to_band_end": 68, "difficulty_index": 5, "player_emotion": "\u7D27\u5F20 \u6709\u70B9\u6C14", "design_event": "\u4F4E\u91CD\u529B\u6362\u6321 \u6613\u788E\u6BD4\u4F8B\u4E0A\u5347" }, { "band": "\u538B\u529B", "layer_min": 31, "layer_max": 40, "avg_sec_per_jump": 1.8, "cumulative_sec_mid": 70, "survival_rate_to_band_end": 52, "difficulty_index": 7, "player_emotion": "\u624B\u5FD9 \u60F3\u518D\u6765\u4E00\u6B21", "design_event": "\u6613\u788E30% \u9AD8\u538B\u6BB5" }, { "band": "\u6781\u9650", "layer_min": 41, "layer_max": 50, "avg_sec_per_jump": 1.85, "cumulative_sec_mid": 87.5, "survival_rate_to_band_end": 40, "difficulty_index": 7, "player_emotion": "\u5C4F\u4F4F\u547C\u5438", "design_event": "\u6253\u6ED1 \u590D\u6D3B\u9AD8\u53D1\u6BB5" }, { "band": "\u9AD8\u624B", "layer_min": 51, "layer_max": 60, "avg_sec_per_jump": 1.9, "cumulative_sec_mid": 105, "survival_rate_to_band_end": 30, "difficulty_index": 9, "player_emotion": "\u5FC3\u6D41", "design_event": "\u865A\u7A7A\u6E10\u9690 \u5224\u5B9A\u6536\u7A84 \u699C\u5355\u5206\u6C34\u5CAD" }, { "band": "\u957F\u8DD1", "layer_min": 61, "layer_max": 80, "avg_sec_per_jump": 1.95, "cumulative_sec_mid": 140, "survival_rate_to_band_end": 18, "difficulty_index": 10, "player_emotion": "\u75B2\u60EB\u4F46\u4E0D\u60F3\u505C", "design_event": "\u95F4\u8DDD\u6301\u7EED\u589E\u957F" }, { "band": "\u795E\u8BDD", "layer_min": 81, "layer_max": 999, "avg_sec_per_jump": 2, "cumulative_sec_mid": 175, "survival_rate_to_band_end": 10, "difficulty_index": 10, "player_emotion": "\u70AB\u8000\u72B6\u6001", "design_event": "\u5206\u4EAB\u94A9\u5B50" }], "tb_ad": [{ "placement_id": "ad_revive", "name": "\u590D\u6D3B", "ad_type": "rewarded", "trigger_condition": "\u843D\u7A7A\u4E14\u672C\u5C40\u5206\u6570>=\u4E2A\u4EBA\u6700\u9AD8\u520680%", "daily_cap": 3, "session_cap": 3, "per_game_cap": 1, "min_interval_sec": 0, "reward": "\u539F\u5730\u590D\u6D3B \u5206\u6570\u4FDD\u7559 Combo\u5F521", "fail_fallback": "\u6BCF\u65E5\u7B2C1\u6B21\u53EF\u7528\u590D\u6D3B\u5238\u66FF\u4EE3 \u5176\u4F59\u76F4\u63A5\u7ED3\u7B97", "priority": "P0", "enabled_mvp": 1 }, { "placement_id": "ad_double_coin", "name": "\u53CC\u500D\u91D1\u5E01", "ad_type": "rewarded", "trigger_condition": "\u7ED3\u7B97\u9875\u70B9\u51FB\u53CC\u500D\u6309\u94AE", "daily_cap": 5, "session_cap": 5, "per_game_cap": 1, "min_interval_sec": 0, "reward": "\u672C\u5C40\u91D1\u5E01x2", "fail_fallback": "Toast \u7F51\u7EDC\u5F02\u5E38 \u8BF7\u7A0D\u540E", "priority": "P0", "enabled_mvp": 1 }, { "placement_id": "ad_daily_retry", "name": "\u6BCF\u65E5\u6311\u6218\u52A0\u6B21\u6570", "ad_type": "rewarded", "trigger_condition": "\u5F53\u65E5\u514D\u8D393\u6B21\u7528\u5C3D", "daily_cap": 2, "session_cap": 2, "per_game_cap": 0, "min_interval_sec": 0, "reward": "\u5F53\u65E5\u6311\u6218\u6B21\u6570+1", "fail_fallback": "Toast \u63D0\u793A\u660E\u65E5\u518D\u6765", "priority": "P0", "enabled_mvp": 1 }, { "placement_id": "ad_coin_chest", "name": "\u91D1\u5E01\u5B9D\u7BB1", "ad_type": "rewarded", "trigger_condition": "\u9996\u9875\u5B9D\u7BB1\u51B7\u5374\u5B8C\u6210", "daily_cap": 3, "session_cap": 3, "per_game_cap": 0, "min_interval_sec": 600, "reward": "150-300\u91D1\u5E01\u968F\u673A", "fail_fallback": "\u6309\u94AE\u7F6E\u7070 \u663E\u793A\u5012\u8BA1\u65F6", "priority": "P0", "enabled_mvp": 1 }, { "placement_id": "ad_quest_bonus", "name": "\u5168\u52E4\u5B9D\u7BB1\u52A0\u500D", "ad_type": "rewarded", "trigger_condition": "\u6BCF\u65E5\u4EFB\u52A1\u5168\u90E8\u5B8C\u6210", "daily_cap": 1, "session_cap": 1, "per_game_cap": 0, "min_interval_sec": 0, "reward": "\u989D\u5916150\u91D1\u5E01", "fail_fallback": "\u53EA\u53D1\u57FA\u7840150", "priority": "P1", "enabled_mvp": 1 }, { "placement_id": "ad_skin_trial", "name": "\u76AE\u80A4\u8BD5\u7528", "ad_type": "rewarded", "trigger_condition": "\u76AE\u80A4\u8BE6\u60C5\u9875", "daily_cap": 2, "session_cap": 2, "per_game_cap": 0, "min_interval_sec": 0, "reward": "\u8BE5\u76AE\u80A424\u5C0F\u65F6\u8BD5\u7528", "fail_fallback": "Toast \u8BD5\u7528\u5931\u8D25", "priority": "P1", "enabled_mvp": 1 }, { "placement_id": "int_gameover", "name": "\u7ED3\u7B97\u63D2\u5C4F", "ad_type": "interstitial", "trigger_condition": "\u7ED3\u7B97\u9875\u5173\u95ED\u540E \u4E14\u6EE1\u8DB3\u9891\u63A7", "daily_cap": 8, "session_cap": 8, "per_game_cap": 0, "min_interval_sec": 90, "reward": "\u65E0", "fail_fallback": "\u8DF3\u8FC7\u4E0D\u63D0\u793A", "priority": "P0", "enabled_mvp": 1 }, { "placement_id": "int_home", "name": "\u9996\u9875\u63D2\u5C4F", "ad_type": "interstitial", "trigger_condition": "\u4ECE\u540E\u53F0\u5207\u56DE\u9996\u9875", "daily_cap": 3, "session_cap": 3, "per_game_cap": 0, "min_interval_sec": 180, "reward": "\u65E0", "fail_fallback": "\u8DF3\u8FC7\u4E0D\u63D0\u793A", "priority": "P1", "enabled_mvp": 0 }], "tb_quest": [{ "quest_id": "Q01", "name": "\u73A9\u4E0A 3 \u5C40", "type": "play_games", "target_value": 3, "reward_coin": 100, "reward_item": "none", "refresh": "daily", "desc": "\u4EFB\u610F\u6A21\u5F0F\u5B8C\u62103\u5C40" }, { "quest_id": "Q02", "name": "\u7D2F\u8BA1 8 \u6B21\u5B8C\u7F8E\u843D\u70B9", "type": "perfect_count", "target_value": 8, "reward_coin": 120, "reward_item": "none", "refresh": "daily", "desc": "Perfect \u8BA1\u6570" }, { "quest_id": "Q03", "name": "\u89C2\u770B 1 \u6B21\u6FC0\u52B1\u89C6\u9891", "type": "ad_watch", "target_value": 1, "reward_coin": 150, "reward_item": "none", "refresh": "daily", "desc": "\u4EFB\u610F\u6FC0\u52B1\u89C6\u9891\u4F4D" }, { "quest_id": "Q04", "name": "\u5206\u4EAB 1 \u6B21\u6218\u7EE9", "type": "share", "target_value": 1, "reward_coin": 100, "reward_item": "none", "refresh": "daily", "desc": "\u4EFB\u610F\u5206\u4EAB\u6E20\u9053" }, { "quest_id": "Q05", "name": "\u53C2\u4E0E 1 \u6B21\u6BCF\u65E5\u6311\u6218", "type": "daily_challenge", "target_value": 1, "reward_coin": 120, "reward_item": "none", "refresh": "daily", "desc": "\u8FDB\u5165\u5E76\u5B8C\u62101\u5C40" }, { "quest_id": "Q06", "name": "\u7D2F\u8BA1\u901A\u8FC7 40 \u5C42", "type": "layer_total", "target_value": 40, "reward_coin": 150, "reward_item": "revive_ticket_x1", "refresh": "weekly", "desc": "\u672C\u5468\u7D2F\u8BA1 \u6BCF\u5468\u4E00\u5237\u65B0" }], "tb_signin": [{ "day": 1, "reward_coin": 100, "reward_item": "none", "item_count": 0, "desc": "\u7B7E\u5230\u8D77\u59CB" }, { "day": 2, "reward_coin": 120, "reward_item": "none", "item_count": 0, "desc": "" }, { "day": 3, "reward_coin": 150, "reward_item": "revive_ticket", "item_count": 1, "desc": "\u590D\u6D3B\u5238" }, { "day": 4, "reward_coin": 150, "reward_item": "none", "item_count": 0, "desc": "" }, { "day": 5, "reward_coin": 200, "reward_item": "none", "item_count": 0, "desc": "" }, { "day": 6, "reward_coin": 200, "reward_item": "double_coin_ticket", "item_count": 1, "desc": "\u53CC\u500D\u91D1\u5E01\u5238" }, { "day": 7, "reward_coin": 300, "reward_item": "skin_trial_ticket", "item_count": 1, "desc": "\u76AE\u80A4\u8BD5\u7528\u5238 24h" }], "tb_shop": [{ "item_id": "role_01", "name": "\u5706\u6EDA\u6EDA", "type": "role", "unlock_type": "default", "price_or_condition": 0, "mvp_enabled": 1, "desc": "\u521D\u59CB\u89D2\u8272 \u5706\u5F62" }, { "item_id": "role_02", "name": "\u65B9\u5757\u541B", "type": "role", "unlock_type": "coin", "price_or_condition": 800, "mvp_enabled": 1, "desc": "\u65B9\u5F62 \u843D\u5730\u65B9\u6846\u9707\u611F" }, { "item_id": "role_03", "name": "\u8C46\u4E01", "type": "role", "unlock_type": "coin", "price_or_condition": 1e3, "mvp_enabled": 1, "desc": "\u5C0F\u4E00\u53F7 \u5224\u5B9A\u4E0D\u53D8" }, { "item_id": "role_04", "name": "\u55B5\u55B5", "type": "role", "unlock_type": "coin", "price_or_condition": 1500, "mvp_enabled": 1, "desc": "\u732B\u8033 \u84C4\u529B\u65F6\u538B\u6241" }, { "item_id": "role_05", "name": "\u95EA\u7535", "type": "role", "unlock_type": "coin", "price_or_condition": 900, "mvp_enabled": 0, "desc": "[V1.1] \u8DF3\u8D77\u5E26\u5C3E\u8FF9" }, { "item_id": "role_06", "name": "\u6CE1\u6CE1", "type": "role", "unlock_type": "coin", "price_or_condition": 1e3, "mvp_enabled": 0, "desc": "[V1.1] \u534A\u900F\u660E \u843D\u5730\u6D9F\u6F2A" }, { "item_id": "role_07", "name": "\u94C1\u76AE", "type": "role", "unlock_type": "coin", "price_or_condition": 1100, "mvp_enabled": 0, "desc": "[V1.1] \u91D1\u5C5E\u8D28\u611F \u843D\u5730\u706B\u82B1" }, { "item_id": "role_08", "name": "\u661F\u5C18", "type": "role", "unlock_type": "coin", "price_or_condition": 1200, "mvp_enabled": 0, "desc": "[V1.1] \u7C92\u5B50\u62D6\u5C3E" }, { "item_id": "theme_01", "name": "\u82D4\u539F\u4E3B\u9898", "type": "theme", "unlock_type": "default", "price_or_condition": 0, "mvp_enabled": 1, "desc": "\u9ED8\u8BA4\u4E3B\u9898 \u7A0B\u5E8F\u5316\u8C03\u8272 \u4E0D\u5360\u7F8E\u672F\u8D44\u6E90" }, { "item_id": "theme_02", "name": "\u7194\u5CA9\u4E3B\u9898", "type": "theme", "unlock_type": "achievement", "price_or_condition": 20, "mvp_enabled": 1, "desc": "\u5386\u53F2\u6700\u9AD8 20 \u5C42\u89E3\u9501" }, { "item_id": "theme_03", "name": "\u6DF1\u6D77\u4E3B\u9898", "type": "theme", "unlock_type": "achievement", "price_or_condition": 40, "mvp_enabled": 1, "desc": "\u5386\u53F2\u6700\u9AD8 40 \u5C42\u89E3\u9501" }, { "item_id": "theme_04", "name": "\u865A\u7A7A\u4E3B\u9898", "type": "theme", "unlock_type": "achievement", "price_or_condition": 60, "mvp_enabled": 1, "desc": "\u5386\u53F2\u6700\u9AD8 60 \u5C42\u89E3\u9501" }, { "item_id": "theme_05", "name": "\u9713\u8679\u4E3B\u9898", "type": "theme", "unlock_type": "achievement", "price_or_condition": 70, "mvp_enabled": 0, "desc": "[V1.1] \u5386\u53F2\u6700\u9AD8 70 \u5C42\u89E3\u9501" }, { "item_id": "theme_06", "name": "\u51B0\u6676\u4E3B\u9898", "type": "theme", "unlock_type": "achievement", "price_or_condition": 80, "mvp_enabled": 0, "desc": "[V1.1] \u5386\u53F2\u6700\u9AD8 80 \u5C42\u89E3\u9501" }], "tb_analytics": [{ "event_name": "app_launch", "event_desc": "\u542F\u52A8", "trigger_timing": "\u51B7\u542F\u52A8\u5B8C\u6210", "params": "scene|from_user|launch_count", "level": "P0", "note": "" }, { "event_name": "login_success", "event_desc": "\u767B\u5F55\u6210\u529F", "trigger_timing": "\u6362\u53D6 session \u540E", "params": "is_new_user|cost_ms", "level": "P0", "note": "" }, { "event_name": "home_show", "event_desc": "\u9996\u9875\u66DD\u5149", "trigger_timing": "\u9996\u9875\u9996\u5E27\u5B8C\u6210", "params": "coin|best_score|today_played", "level": "P0", "note": "v0.3 \u79FB\u9664 rank_tier \u9996\u7248\u65E0\u6BB5\u4F4DUI" }, { "event_name": "game_start", "event_desc": "\u5BF9\u5C40\u5F00\u59CB", "trigger_timing": "\u8FDB\u5165\u5BF9\u5C40", "params": "mode|seed|layer_start|attempt_index", "level": "P0", "note": "" }, { "event_name": "jump", "event_desc": "\u4E00\u6B21\u8DF3\u8DC3", "trigger_timing": "\u677E\u624B\u8D77\u8DF3\u77AC\u95F4", "params": "layer|charge_ms|platform_type|err_px|result|combo", "level": "P0", "note": "result: perfect/steady/risk/snap" }, { "event_name": "land_fail", "event_desc": "\u843D\u7A7A", "trigger_timing": "\u5224\u5B9A\u843D\u7A7A", "params": "layer|err_px|err_side|platform_type|charge_ms", "level": "P0", "note": "" }, { "event_name": "game_over", "event_desc": "\u5BF9\u5C40\u7ED3\u675F", "trigger_timing": "\u7ED3\u7B97\u9762\u677F\u5F39\u51FA", "params": "mode|layer|score|perfect_max|combo_max|duration_ms|cause", "level": "P0", "note": "" }, { "event_name": "revive_offer", "event_desc": "\u590D\u6D3B\u5F39\u7A97\u66DD\u5149", "trigger_timing": "\u5F39\u7A97\u5C55\u793A", "params": "layer|score|best_score|eligible|ticket_available", "level": "P0", "note": "" }, { "event_name": "revive_click", "event_desc": "\u70B9\u51FB\u590D\u6D3B", "trigger_timing": "\u70B9\u51FB\u590D\u6D3B\u6309\u94AE", "params": "layer|score|cost_type", "level": "P0", "note": "" }, { "event_name": "revive_result", "event_desc": "\u590D\u6D3B\u7ED3\u679C", "trigger_timing": "\u5E7F\u544A\u56DE\u8C03\u6216\u5238\u6D88\u8017\u5B8C\u6210", "params": "success|cost_type|layer|ticket_used_today", "level": "P0", "note": "" }, { "event_name": "ad_request", "event_desc": "\u5E7F\u544A\u8BF7\u6C42", "trigger_timing": "\u8C03\u7528\u5E7F\u544A API", "params": "placement|ad_type", "level": "P0", "note": "" }, { "event_name": "ad_load_fail", "event_desc": "\u5E7F\u544A\u62C9\u53D6\u5931\u8D25", "trigger_timing": "onError", "params": "placement|err_code|err_msg", "level": "P0", "note": "" }, { "event_name": "ad_show", "event_desc": "\u5E7F\u544A\u5C55\u793A", "trigger_timing": "onShow", "params": "placement|ad_type", "level": "P0", "note": "" }, { "event_name": "ad_complete", "event_desc": "\u6FC0\u52B1\u89C6\u9891\u770B\u5B8C", "trigger_timing": "onClose \u4E14 isEnded", "params": "placement|reward_type", "level": "P0", "note": "" }, { "event_name": "ad_close_early", "event_desc": "\u4E2D\u9014\u5173\u95ED", "trigger_timing": "onClose \u672A\u770B\u5B8C", "params": "placement|progress", "level": "P0", "note": "" }, { "event_name": "interstitial_show", "event_desc": "\u63D2\u5C4F\u5C55\u793A", "trigger_timing": "\u63D2\u5C4F onShow", "params": "placement|games_since_last", "level": "P0", "note": "" }, { "event_name": "share_click", "event_desc": "\u70B9\u51FB\u5206\u4EAB", "trigger_timing": "\u70B9\u51FB\u5206\u4EAB\u6309\u94AE", "params": "channel|layer|score|mode", "level": "P0", "note": "" }, { "event_name": "share_result", "event_desc": "\u5206\u4EAB\u56DE\u8C03", "trigger_timing": "\u5206\u4EAB\u6210\u529F\u6216\u5931\u8D25", "params": "channel|success", "level": "P1", "note": "" }, { "event_name": "daily_enter", "event_desc": "\u8FDB\u5165\u6BCF\u65E5\u6311\u6218", "trigger_timing": "\u70B9\u51FB\u6311\u6218\u5165\u53E3", "params": "attempt_used|best_today|seed", "level": "P0", "note": "" }, { "event_name": "daily_attempt_used", "event_desc": "\u6D88\u8017\u6311\u6218\u6B21\u6570", "trigger_timing": "\u5F00\u5C40\u6263\u6B21\u6570", "params": "attempt_index|cost_type", "level": "P0", "note": "" }, { "event_name": "daily_rank_reward", "event_desc": "\u6BCF\u65E5\u699C\u53D1\u5956", "trigger_timing": "\u6B21\u65E5\u7ED3\u7B97\u4E0B\u53D1\u5956\u52B1", "params": "seed|rank|coin|in_coin_cap", "level": "P0", "note": "v0.3 \u65B0\u589E" }, { "event_name": "quest_complete", "event_desc": "\u4EFB\u52A1\u5B8C\u6210", "trigger_timing": "\u76EE\u6807\u8FBE\u6210", "params": "quest_id|reward_coin", "level": "P1", "note": "" }, { "event_name": "signin_claim", "event_desc": "\u7B7E\u5230\u9886\u53D6", "trigger_timing": "\u70B9\u51FB\u9886\u53D6", "params": "day|reward_coin|streak", "level": "P1", "note": "" }, { "event_name": "shop_open", "event_desc": "\u6253\u5F00\u5546\u5E97", "trigger_timing": "\u8FDB\u5165\u5546\u5E97", "params": "tab|coin", "level": "P1", "note": "" }, { "event_name": "skin_unlock", "event_desc": "\u76AE\u80A4\u89E3\u9501", "trigger_timing": "\u8D2D\u4E70\u6216\u6210\u5C31\u89E3\u9501", "params": "item_id|unlock_type|coin_cost", "level": "P1", "note": "" }, { "event_name": "skin_equip", "event_desc": "\u5207\u6362\u76AE\u80A4", "trigger_timing": "\u88C5\u5907\u751F\u6548", "params": "item_id|type", "level": "P1", "note": "" }, { "event_name": "achievement_unlock", "event_desc": "\u6210\u5C31\u8FBE\u6210", "trigger_timing": "\u6210\u5C31\u6761\u4EF6\u89E6\u53D1", "params": "achievement_id|condition|reward_type|reward_value", "level": "P1", "note": "v0.3 \u65B0\u589E" }, { "event_name": "coin_change", "event_desc": "\u91D1\u5E01\u53D8\u52A8", "trigger_timing": "\u4EFB\u610F\u91D1\u5E01\u7ED3\u7B97", "params": "reason|delta|balance", "level": "P0", "note": "reason \u542B daily_rank" }, { "event_name": "leaderboard_open", "event_desc": "\u6253\u5F00\u6392\u884C\u699C", "trigger_timing": "\u8FDB\u5165\u6392\u884C\u699C", "params": "tab|my_rank|scope", "level": "P1", "note": "" }, { "event_name": "rank_up", "event_desc": "\u6BB5\u4F4D\u63D0\u5347", "trigger_timing": "\u6BB5\u4F4D\u53D8\u5316", "params": "from_rank|to_rank", "level": "P2", "note": "v0.3 \u53EA\u57CB\u70B9\u4E0D\u9732UI V1.1 \u5C55\u793A" }, { "event_name": "tutorial_step", "event_desc": "\u65B0\u624B\u5F15\u5BFC\u6B65\u9AA4", "trigger_timing": "\u6BCF\u6B65\u5B8C\u6210", "params": "step|duration_ms", "level": "P0", "note": "" }, { "event_name": "session_end", "event_desc": "\u4F1A\u8BDD\u7ED3\u675F", "trigger_timing": "onHide \u6216\u9000\u51FA", "params": "duration_ms|games|ads_watched", "level": "P0", "note": "" }, { "event_name": "perf_sample", "event_desc": "\u6027\u80FD\u91C7\u6837", "trigger_timing": "\u6BCF 30s", "params": "fps|mem_mb|device", "level": "P1", "note": "" }], "tb_achievement": [{ "achievement_id": "A01", "name": "\u521D\u51FA\u8305\u5E90", "condition_type": "best_layer", "threshold": 10, "reward_type": "coin", "reward_value": 200, "mvp_enabled": 1, "desc": "\u9996\u6B21\u5230\u8FBE10\u5C42" }, { "achievement_id": "A02", "name": "\u7194\u5CA9\u65C5\u4EBA", "condition_type": "best_layer", "threshold": 20, "reward_type": "theme", "reward_value": "theme_02", "mvp_enabled": 1, "desc": "\u5230\u8FBE20\u5C42 \u89E3\u9501\u7194\u5CA9\u4E3B\u9898" }, { "achievement_id": "A03", "name": "\u767B\u9AD8\u5C11\u5E74", "condition_type": "best_layer", "threshold": 30, "reward_type": "coin", "reward_value": 400, "mvp_enabled": 1, "desc": "\u5230\u8FBE30\u5C42" }, { "achievement_id": "A04", "name": "\u6DF1\u6D77\u6F5C\u884C", "condition_type": "best_layer", "threshold": 40, "reward_type": "theme", "reward_value": "theme_03", "mvp_enabled": 1, "desc": "\u5230\u8FBE40\u5C42 \u89E3\u9501\u6DF1\u6D77\u4E3B\u9898" }, { "achievement_id": "A05", "name": "\u8001\u7EC3\u4E00\u8DF3", "condition_type": "best_layer", "threshold": 50, "reward_type": "coin", "reward_value": 600, "mvp_enabled": 1, "desc": "\u5230\u8FBE50\u5C42" }, { "achievement_id": "A06", "name": "\u865A\u7A7A\u884C\u8005", "condition_type": "best_layer", "threshold": 60, "reward_type": "theme", "reward_value": "theme_04", "mvp_enabled": 1, "desc": "\u5230\u8FBE60\u5C42 \u89E3\u9501\u865A\u7A7A\u4E3B\u9898" }, { "achievement_id": "A07", "name": "\u9713\u8679\u730E\u624B", "condition_type": "best_layer", "threshold": 70, "reward_type": "theme", "reward_value": "theme_05", "mvp_enabled": 0, "desc": "[V1.1] \u5230\u8FBE70\u5C42" }, { "achievement_id": "A08", "name": "\u51B0\u6676\u4E4B\u738B", "condition_type": "best_layer", "threshold": 80, "reward_type": "theme", "reward_value": "theme_06", "mvp_enabled": 0, "desc": "[V1.1] \u5230\u8FBE80\u5C42" }], "tb_charge": [14e4, 140211, 140485, 140789, 141114, 141456, 141812, 142180, 142559, 142947, 143344, 143749, 144162, 144582, 145008, 145440, 145878, 146321, 146770, 147224, 147683, 148146, 148614, 149086, 149562, 150042, 150526, 151013, 151505, 151999, 152498, 152999, 153504, 154012, 154523, 155037, 155554, 156074, 156597, 157122, 157650, 158181, 158715, 159250, 159789, 160330, 160873, 161419, 161967, 162517, 163070, 163625, 164182, 164741, 165302, 165865, 166430, 166998, 167567, 168139, 168712, 169287, 169864, 170443, 171024, 171606, 172191, 172777, 173365, 173955, 174546, 175139, 175734, 176330, 176928, 177528, 178129, 178732, 179336, 179942, 180550, 181159, 181769, 182381, 182995, 183610, 184226, 184844, 185463, 186084, 186706, 187329, 187954, 188580, 189208, 189837, 190467, 191098, 191731, 192365, 193e3, 193637, 194275, 194914, 195555, 196196, 196839, 197483, 198128, 198775, 199422, 200071, 200721, 201372, 202025, 202678, 203333, 203989, 204645, 205303, 205962, 206623, 207284, 207946, 208610, 209274, 209940, 210606, 211274, 211943, 212612, 213283, 213955, 214628, 215302, 215977, 216652, 217329, 218007, 218686, 219366, 220046, 220728, 221411, 222095, 222779, 223465, 224151, 224839, 225527, 226216, 226906, 227597, 228289, 228982, 229676, 230371, 231067, 231763, 232460, 233159, 233858, 234558, 235259, 235960, 236663, 237366, 238071, 238776, 239482, 240189, 240896, 241605, 242314, 243024, 243735, 244447, 245159, 245873, 246587, 247302, 248017, 248734, 249451, 250169, 250888, 251608, 252328, 253050, 253771, 254494, 255218, 255942, 256667, 257393, 258119, 258847, 259575, 260303, 261033, 261763, 262494, 263226, 263958, 264691, 265425, 266159, 266895, 267631, 268367, 269105, 269843, 270582, 271321, 272061, 272802, 273544, 274286, 275029, 275773, 276517, 277262, 278008, 278754, 279501, 280249, 280997, 281746, 282495, 283246, 283997, 284748, 285501, 286254, 287007, 287761, 288516, 289272, 290028, 290785, 291542, 292300, 293059, 293818, 294578, 295338, 296099, 296861, 297624, 298387, 299150, 299914, 300679, 301445, 302211, 302977, 303745, 304513, 305281, 306050, 306820, 307590, 308361, 309132, 309904, 310677, 311450, 312224, 312998, 313773, 314548, 315324, 316101, 316878, 317656, 318434, 319213, 319993, 320773, 321553, 322335, 323116, 323899, 324681, 325465, 326249, 327033, 327818, 328604, 329390, 330177, 330964, 331751, 332540, 333329, 334118, 334908, 335698, 336489, 337281, 338073, 338865, 339658, 340452, 341246, 342041, 342836, 343632, 344428, 345225, 346022, 346820, 347618, 348417, 349216, 350016, 350816, 351617, 352418, 353220, 354022, 354825, 355629, 356432, 357237, 358042, 358847, 359653, 360459, 361266, 362073, 362881, 363689, 364498, 365307, 366117, 366927, 367738, 368549, 369361, 370173, 370985, 371798, 372612, 373426, 374241, 375056, 375871, 376687, 377503, 378320, 379138, 379955, 380774, 381592, 382412, 383231, 384051, 384872, 385693, 386514, 387336, 388159, 388982, 389805, 390629, 391453, 392278, 393103, 393928, 394754, 395581, 396408, 397235, 398063, 398891, 399720, 400549, 401378, 402208, 403039, 403870, 404701, 405533, 406365, 407197, 408030, 408864, 409698, 410532, 411367, 412202, 413038, 413874, 414710, 415547, 416384, 417222, 418060, 418899, 419738, 420577, 421417, 422257, 423098, 423939, 424781, 425623, 426465, 427308, 428151, 428994, 429838, 430683, 431528, 432373, 433218, 434064, 434911, 435758, 436605, 437453, 438301, 439149, 439998, 440847, 441697, 442547, 443397, 444248, 445099, 445951, 446803, 447656, 448508, 449362, 450215, 451069, 451924, 452778, 453634, 454489, 455345, 456201, 457058, 457915, 458773, 459631, 460489, 461347, 462207, 463066, 463926, 464786, 465646, 466507, 467369, 468230, 469092, 469955, 470818, 471681, 472544, 473408, 474273, 475137, 476002, 476868, 477734, 478600, 479466, 480333, 481201, 482068, 482936, 483805, 484673, 485542, 486412, 487282, 488152, 489022, 489893, 490765, 491636, 492508, 493381, 494253, 495126, 496e3, 496874, 497748, 498622, 499497, 500372, 501248, 502124, 503e3, 503877, 504754, 505631, 506509, 507387, 508265, 509144, 510023, 510903, 511782, 512663, 513543, 514424, 515305, 516187, 517068, 517951, 518833, 519716, 520599, 521483, 522367, 523251, 524136, 525021, 525906, 526791, 527677, 528564, 529450, 530337, 531225, 532112, 533e3, 533888, 534777, 535666, 536555, 537445, 538335, 539225, 540116, 541007, 541898, 542790, 543682, 544574, 545467, 546360, 547253, 548146, 549040, 549935, 550829, 551724, 552619, 553515, 554411, 555307, 556203, 557100, 557997, 558895, 559793, 560691, 561589, 562488, 563387, 564286, 565186, 566086, 566986, 567887, 568788, 569689, 570591, 571493, 572395, 573298, 574200, 575104, 576007, 576911, 577815, 578719, 579624, 580529, 581435, 582340, 583246, 584152, 585059, 585966, 586873, 587781, 588688, 589597, 590505, 591414, 592323, 593232, 594142, 595052, 595962, 596873, 597783, 598695, 599606, 600518, 601430, 602342, 603255, 604168, 605081, 605995, 606909, 607823, 608737, 609652, 610567, 611482, 612398, 613314, 614230, 615147, 616064, 616981, 617898, 618816, 619734, 620652, 621571, 622490, 623409, 624328, 625248, 626168, 627088, 628009, 628930, 629851, 630773, 631694, 632616, 633539, 634461, 635384, 636308, 637231, 638155, 639079, 640003, 640928, 641853, 642778, 643704, 644629, 645556, 646482, 647408, 648335, 649263, 650190, 651118, 652046, 652974, 653903, 654832, 655761, 656690, 657620, 658550, 659480, 660411, 661342, 662273, 663204, 664136, 665068, 666e3, 666932, 667865, 668798, 669732, 670665, 671599, 672533, 673468, 674402, 675337, 676272, 677208, 678144, 679080, 680016, 680953, 681889, 682827, 683764, 684702, 685639, 686578, 687516, 688455, 689394, 690333, 691273, 692212, 693153, 694093, 695033, 695974, 696915, 697857, 698799, 699740, 700683, 701625, 702568, 703511, 704454, 705398, 706341, 707285, 708230, 709174, 710119, 711064, 712009, 712955, 713901, 714847, 715793, 716740, 717687, 718634, 719582, 720529, 721477, 722425, 723374, 724323, 725271, 726221, 727170, 728120, 729070, 730020, 730971, 731921, 732872, 733824, 734775, 735727, 736679, 737631, 738584, 739536, 740490, 741443, 742396, 743350, 744304, 745258, 746213, 747168, 748123, 749078, 750034, 750989, 751946, 752902, 753858, 754815, 755772, 756729, 757687, 758645, 759603, 760561, 761520, 762478, 763437, 764397, 765356, 766316, 767276, 768236, 769197, 770157, 771118, 772079, 773041, 774003, 774965, 775927, 776889, 777852, 778815, 779778, 780741, 781705, 782669, 783633, 784597, 785562, 786527, 787492, 788457, 789423, 790389, 791355, 792321, 793287, 794254, 795221, 796188, 797156, 798124, 799092, 800060, 801028, 801997, 802966, 803935, 804904, 805874, 806844, 807814, 808784, 809755, 810725, 811696, 812668, 813639, 814611, 815583, 816555, 817527, 818500, 819473, 820446, 821419, 822393, 823367, 824341, 825315, 826289, 827264, 828239, 829214, 830190, 831165, 832141, 833117, 834094, 835070, 836047, 837024, 838001, 838979, 839957, 840934, 841913, 842891, 843870, 844848, 845828, 846807, 847786, 848766, 849746, 850726, 851707, 852687, 853668, 854649, 855631, 856612, 857594, 858576, 859558, 860541, 861523, 862506, 863489, 864473, 865456, 866440, 867424, 868408, 869393, 870377, 871362, 872347, 873333, 874318, 875304, 876290, 877276, 878263, 879249, 880236, 881223, 882211, 883198, 884186, 885174, 886162, 887150, 888139, 889128, 890117, 891106, 892096, 893085, 894075, 895065, 896056, 897046, 898037, 899028, 900019, 901011, 902002, 902994, 903986, 904979, 905971, 906964, 907957, 908950, 909943, 910937, 911931, 912925, 913919, 914913, 915908, 916903, 917898, 918893, 919889, 920885, 921880, 922877, 923873, 924870, 925866, 926863, 927860, 928858, 929855, 930853, 931851, 932850, 933848, 934847, 935845, 936845, 937844, 938843, 939843, 940843, 941843, 942843, 943844, 944845, 945846, 946847, 947848, 948850, 949851, 950853, 951856, 952858, 953861, 954863, 955866, 956870, 957873, 958877, 959881, 960885, 961889, 962893, 963898, 964903, 965908, 966913, 967919, 968924, 969930, 970936, 971942, 972949, 973956, 974963, 975970, 976977, 977984, 978992, 98e4] };

// ../shared/tables.js
var Q = 1e3;
var UNIT_MICRO = 1e6;
var UNIT_Q = {
  0: { x: 0, y: 1e6 },
  [-55]: { x: -819152, y: 573576 },
  55: { x: 819152, y: 573576 }
};
function unitQ(dirDeg) {
  const u = UNIT_Q[dirDeg];
  if (!u) throw new Error(`\u975E\u6CD5\u65B9\u5411 ${dirDeg}`);
  return u;
}
var Tables = class {
  /** @param {TablesBundle} bundle */
  constructor(bundle) {
    this.global = /* @__PURE__ */ new Map();
    this.planets = [];
    this.bands = [];
    this.platformTypes = /* @__PURE__ */ new Map();
    this.combo = [];
    this.score = /* @__PURE__ */ new Map();
    for (const row of Object.values(bundle.global)) this.global.set(row.param_key, row.value);
    for (const row of Object.values(bundle.score)) this.score.set(row.rule_key, row.value);
    const slipLockMs = this.num("ICE_SLIP_LOCK_MS");
    for (const p of bundle.planet) {
      this.planets.push({
        id: String(p.planet_id),
        name: String(p.name),
        from: Number(p.layer_min),
        to: Number(p.layer_max),
        gravityMulMilli: Math.round(Number(p.gravity_mul) * 1e3),
        airtimeMulMilli: Math.round(Number(p.airtime_mul) * 1e3),
        gapBaseQ: Math.round(Number(p.gap_base_px) * Q),
        gapJitterQ: Math.round(Number(p.gap_jitter_px) * Q),
        gapGrowthMilli: Math.round(Number(p.gap_growth_per_layer) * 1e3),
        widthMulMilli: Math.round(Number(p.width_mul) * 1e3),
        fragileGapMaxQ: Math.round(Number(p.fragile_gap_max_px) * Q),
        themeColor: String(p.theme_color),
        // 冰晶星落地 150ms 打滑（02 表 special_rule），其余星球无锁定
        slipLockMs: String(p.planet_id) === "P05" ? slipLockMs : 0
      });
    }
    for (const b of bundle.difficulty) {
      this.bands.push({
        id: String(b.band_id),
        from: Number(b.layer_min),
        to: Number(b.layer_max),
        normalW: Number(b.normal_w),
        narrowW: Number(b.narrow_w),
        fragileW: Number(b.fragile_w),
        gapScaleMilli: Math.round(Number(b.gap_scale) * 1e3),
        widthScaleMilli: Math.round(Number(b.width_scale) * 1e3),
        perfectBandMulMilli: Math.round(Number(b.perfect_band_mul) * 1e3),
        hardStreakLimit: Number(b.hard_streak_limit)
      });
    }
    for (const t of bundle.platform) {
      const id = String(t.type_id);
      this.platformTypes.set(id, {
        id,
        name: String(t.name),
        widthMulMilli: Math.round(Number(t.width_mul) * 1e3),
        scoreBonus: Number(t.score_bonus),
        coinBonus: Number(t.coin_bonus),
        spawnFromLayer: Number(t.spawn_from_layer),
        mvpEnabled: Number(t.mvp_enabled) === 1,
        colorHint: String(t.color_hint),
        paramA: Number(t.param_a),
        paramB: Number(t.param_b)
      });
    }
    for (const c of bundle.combo) {
      this.combo.push({
        streak: Number(c.perfect_streak),
        multiplierMilli: Math.round(Number(c.multiplier) * 1e3),
        perfectScore: Number(c.perfect_score),
        uiColor: String(c.ui_color),
        sfxPitchMilli: Math.round(Number(c.sfx_pitch) * 1e3),
        screenEffect: String(c.screen_effect)
      });
    }
    this.charge = Int32Array.from(bundle.charge);
    this.assertChargeTable();
  }
  num(key) {
    const v = this.global.get(key);
    if (typeof v === "number") return v;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`\u7F3A\u5C11\u5168\u5C40\u53C2\u6570 ${key}`);
    return n;
  }
  bool(key) {
    return this.num(key) === 1;
  }
  rule(key) {
    const v = this.score.get(key);
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`\u7F3A\u5C11\u8BA1\u5206\u89C4\u5219 ${key}`);
    return n;
  }
  /** 按层号取星球（51 层后 P06 循环） */
  planetFor(layer) {
    for (const p of this.planets) {
      if (layer >= p.from && layer <= p.to) return p;
    }
    return this.planets[this.planets.length - 1];
  }
  /** 按层号取难度带 */
  bandFor(layer) {
    for (const b of this.bands) {
      if (layer >= b.from && layer <= b.to) return b;
    }
    return this.bands[this.bands.length - 1];
  }
  /** 星球首层（11 / 21 / 31 / 41 / 51 …） */
  isPlanetFirstLayer(layer) {
    const planet = this.planetFor(layer);
    return layer === planet.from && layer > 1;
  }
  platformType(id) {
    const t = this.platformTypes.get(id);
    if (!t) throw new Error(`\u672A\u77E5\u5E73\u53F0\u7C7B\u578B ${id}`);
    return t;
  }
  /** 启动期一致性断言（§5.2） */
  assertChargeTable() {
    if (this.charge.length !== 1001) throw new Error(`tb_charge \u957F\u5EA6\u5E94\u4E3A 1001\uFF0C\u5B9E\u9645 ${this.charge.length}`);
    if (this.charge[0] !== 14e4 || this.charge[1e3] !== 98e4) {
      throw new Error(`tb_charge \u9996\u5C3E\u9519\u8BEF\uFF1A${this.charge[0]} / ${this.charge[1e3]}`);
    }
    for (let i = 1; i < this.charge.length; i++) {
      if (!(this.charge[i] > this.charge[i - 1])) throw new Error(`tb_charge \u975E\u5355\u8C03\u9012\u589E\uFF1A${i}`);
    }
  }
};

// src/config.js
var tables = new Tables({
  global: CONFIG.tb_global,
  planet: CONFIG.tb_planet,
  platform: CONFIG.tb_platform,
  difficulty: CONFIG.tb_difficulty,
  combo: CONFIG.tb_combo,
  score: CONFIG.tb_score,
  charge: CONFIG.tb_charge
});
var adPlacements = new Map(CONFIG.tb_ad.map((row) => [String(row.placement_id), row]));
var SCENE_TO_PLACEMENT = {
  revive: "ad_revive",
  double: "ad_double_coin",
  dailyRetry: "ad_daily_retry",
  coinChest: "ad_coin_chest",
  questBonus: "ad_quest_bonus",
  skinTrial: "ad_skin_trial",
  interstitial: "int_gameover"
};
var AD_SCENES = Object.keys(SCENE_TO_PLACEMENT);
var MIN_CLIENT_VERSION = "0.4.0";
var FLAGS = {
  shopEnabled: process.env.HOP_SHOP_ENABLED !== "0",
  rankDaily: process.env.HOP_RANK_DAILY !== "0",
  maintenance: process.env.HOP_MAINTENANCE === "1",
  chestEnabled: process.env.HOP_CHEST_ENABLED === "1"
};

// src/auth.js
var AUTH_SECRET = process.env.HOP_AUTH_SECRET || "HOP_W4_LOCAL_AUTH_SECRET";
var SIGN_SECRET = process.env.HOP_SIGN_SECRET || "HOP_W4_LOCAL_SIGN_SECRET";
function hmac(secret, text) {
  return (0, import_node_crypto.createHmac)("sha256", secret).update(String(text)).digest("hex");
}
function tokenFor(uid) {
  return hmac(AUTH_SECRET, uid).slice(0, 32);
}
function signScore(uid, score, seed) {
  return hmac(SIGN_SECRET, `${uid}|${score}|${seed}`).slice(0, 32);
}
function versionLess(a, b) {
  const pa = String(a).split(".").map((x) => Number(x) || 0);
  const pb = String(b).split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const av = pa[i] ?? 0;
    const bv = pb[i] ?? 0;
    if (av !== bv) return av < bv;
  }
  return false;
}
function checkVersion(event) {
  if (event && event.version && versionLess(event.version, MIN_CLIENT_VERSION)) {
    return fail(1004, { minVersion: MIN_CLIENT_VERSION });
  }
  return null;
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return (0, import_node_crypto.timingSafeEqual)(ba, bb);
}
function requireUser(ctx, event) {
  const uid = event?.uid;
  const token = event?.token;
  if (!uid || !token) return { error: fail(1002) };
  const user = ctx.store.user(uid);
  if (!user || !safeEqual(token, tokenFor(uid))) return { error: fail(1003) };
  if (user.banned) return { error: fail(1003, { reason: "banned" }) };
  return { uid };
}

// ../shared/rng.js
var encoder = new TextEncoder();
function fnv1a32(str) {
  let h = 2166136261;
  const bytes = encoder.encode(str);
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function fmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
function deriveSeed(dateKey, algoVer, salt) {
  return fmix32(fnv1a32(`${dateKey}|${algoVer}|${salt}`));
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, 1 | t);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function dateKeyCN(date = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

// src/seed.js
var ALGO_VER = 1;
var DAILY_SEED_SALT = process.env.HOP_DAILY_SALT || "HOP_PLANET_W4_LOCAL_SALT";
function makeDailySeed(dateKey) {
  return {
    dateKey,
    algoVer: ALGO_VER,
    seed: deriveSeed(dateKey, ALGO_VER, DAILY_SEED_SALT)
  };
}
function currentDateKey(nowMs = Date.now()) {
  return dateKeyCN(new Date(nowMs));
}

// ../shared/adPolicy.js
var AD_ENABLED_DEFAULT = false;
var AD_FALLBACK = {
  revive: { freeDaily: 1, coinCost: 100, label: "\u590D\u6D3B" },
  double: { freeDaily: 1, coinCost: 50, label: "\u53CC\u500D\u91D1\u5E01" },
  dailyRetry: { freeDaily: 1, coinCost: 100, label: "\u6311\u6218\u52A0\u6B21\u6570" }
};
var FALLBACK_SCENES = Object.keys(AD_FALLBACK);
function resolveAdEnabled(raw) {
  if (raw === void 0 || raw === null || raw === "") return AD_ENABLED_DEFAULT;
  return raw === "1" || raw === "true" || raw === "TRUE";
}
function fallbackFor(scene) {
  return AD_FALLBACK[scene] ?? null;
}

// src/store.js
function emptySave() {
  return {
    bestScore: 0,
    bestLayers: 0,
    bestCombo: 0,
    coin: 0,
    coinToday: 0,
    coinDate: "",
    tickets: 0,
    role: "role_01",
    ownedRoles: ["role_01"],
    themeUnlocked: ["theme_01"],
    claimedAchievements: [],
    runs: 0,
    perfectsTotal: 0,
    rev: 0,
    updatedAt: 0
  };
}
var DAILY_FREE = () => tables.num("DAILY_ATTEMPTS_FREE");
var RETRY_MAX = () => 2;
var DAILY_COIN_CAP = () => tables.rule("COIN_DAILY_CAP");
var MemoryStore = class {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.users = /* @__PURE__ */ new Map();
    this.saves = /* @__PURE__ */ new Map();
    this.devices = /* @__PURE__ */ new Map();
    this.daily = /* @__PURE__ */ new Map();
    this.runs = /* @__PURE__ */ new Map();
    this.runList = [];
    this.ads = /* @__PURE__ */ new Map();
    this.free = /* @__PURE__ */ new Map();
    this.nonces = /* @__PURE__ */ new Map();
    this.seeds = /* @__PURE__ */ new Map();
    this.doubled = /* @__PURE__ */ new Map();
    this.revived = /* @__PURE__ */ new Map();
    this.rankSnapshots = /* @__PURE__ */ new Map();
    this.requests = /* @__PURE__ */ new Map();
  }
  dateKey() {
    return currentDateKey(this.now());
  }
  dailySeed(dateKey = this.dateKey()) {
    if (!this.seeds.has(dateKey)) this.seeds.set(dateKey, makeDailySeed(dateKey));
    return this.seeds.get(dateKey);
  }
  user(uid) {
    return this.users.get(uid);
  }
  createUser(uid, nickname = "") {
    const user = { uid, nickname, createdAt: this.now(), banned: false };
    this.users.set(uid, user);
    this.saves.set(uid, emptySave());
    return user;
  }
  getSave(uid) {
    let save = this.saves.get(uid);
    if (!save) {
      save = emptySave();
      this.saves.set(uid, save);
    }
    const today = this.dateKey();
    if (save.coinDate !== today) {
      save.coinDate = today;
      save.coinToday = 0;
    }
    return save;
  }
  dailyState(uid, dateKey = this.dateKey()) {
    const key = `${uid}|${dateKey}`;
    let st = this.daily.get(key);
    if (!st) {
      st = { used: 0, extra: 0 };
      this.daily.set(key, st);
    }
    return { used: st.used, extra: st.extra, limit: DAILY_FREE() + st.extra };
  }
  /** @returns {{ok:boolean, used:number, limit:number}} */
  enterDaily(uid) {
    const dateKey = this.dateKey();
    const key = `${uid}|${dateKey}`;
    const st = this.daily.get(key) ?? { used: 0, extra: 0 };
    const limit = DAILY_FREE() + st.extra;
    if (st.used >= limit) {
      this.daily.set(key, st);
      return { ok: false, used: st.used, limit };
    }
    st.used += 1;
    this.daily.set(key, st);
    return { ok: true, used: st.used, limit };
  }
  /** 广告加次数（ad_daily_retry） */
  addDailyRetry(uid) {
    const dateKey = this.dateKey();
    const key = `${uid}|${dateKey}`;
    const st = this.daily.get(key) ?? { used: 0, extra: 0 };
    if (st.extra >= RETRY_MAX()) return { ok: false, used: st.used, limit: DAILY_FREE() + st.extra };
    st.extra += 1;
    this.daily.set(key, st);
    return { ok: true, used: st.used, limit: DAILY_FREE() + st.extra };
  }
  device(uid, deviceId) {
    const key = `${uid}|${deviceId}`;
    let dev = this.devices.get(key);
    if (!dev) {
      dev = { rev: 0, lastSeen: 0 };
      this.devices.set(key, dev);
    }
    return dev;
  }
  /**
   * 存档合并（§7.1）：bestScore / bestLayers / bestCombo 取最大，集合取并集，
   * 金币与 coinToday 由服务端权威，客户端上报值一律忽略。
   */
  mergeSave(uid, patch = {}, deviceId = "web", baseRev) {
    const save = this.getSave(uid);
    const dev = this.device(uid, deviceId);
    if (Number.isFinite(baseRev) && baseRev !== dev.rev) {
      return { conflict: true, deviceRev: dev.rev, save };
    }
    const num = (v) => Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0;
    save.bestScore = Math.max(save.bestScore, num(patch.bestScore));
    save.bestLayers = Math.max(save.bestLayers, num(patch.bestLayers));
    save.bestCombo = Math.max(save.bestCombo, num(patch.bestCombo));
    if (Number.isFinite(Number(patch.tickets))) {
      save.tickets = Math.max(save.tickets, num(patch.tickets));
    }
    const uniq = (arr) => Array.from(new Set((Array.isArray(arr) ? arr : []).map(String)));
    save.ownedRoles = uniq([...save.ownedRoles, ...uniq(patch.ownedRoles)]);
    save.themeUnlocked = uniq([...save.themeUnlocked, ...uniq(patch.themeUnlocked)]);
    save.claimedAchievements = uniq([...save.claimedAchievements, ...uniq(patch.claimedAchievements)]);
    dev.rev += 1;
    dev.lastSeen = this.now();
    save.rev += 1;
    save.updatedAt = this.now();
    return { conflict: false, deviceRev: dev.rev, save };
  }
  /** 扣金币（返回 false = 不足） */
  spend(uid, amount) {
    const save = this.getSave(uid);
    const cost = Math.max(0, Math.round(Number(amount) || 0));
    if (save.coin < cost) return false;
    save.coin -= cost;
    save.rev += 1;
    save.updatedAt = this.now();
    return true;
  }
  /** 发金币（含每日 1200 上限；返回实际到账，可能被截断） */
  creditCoin(uid, amount) {
    const save = this.getSave(uid);
    const want = Math.max(0, Math.round(Number(amount) || 0));
    const left = Math.max(0, DAILY_COIN_CAP() - save.coinToday);
    const grant = Math.min(want, left);
    save.coin += grant;
    save.coinToday += grant;
    save.rev += 1;
    save.updatedAt = this.now();
    return grant;
  }
  hasRun(runId) {
    return this.runs.has(runId);
  }
  addRun(run) {
    this.runs.set(run.runId, run);
    this.runList.push(run);
  }
  /** 当日排行榜（每个 uid 取最高分，倒序） */
  dailyBoard(dateKey = this.dateKey(), untilTs = Infinity) {
    const best = /* @__PURE__ */ new Map();
    for (const r of this.runList) {
      if (r.mode !== "daily" || r.dateKey !== dateKey || !r.accepted) continue;
      if (r.ts > untilTs) continue;
      const prev = best.get(r.uid);
      if (!prev || r.score > prev.score) best.set(r.uid, r);
    }
    return Array.from(best.values()).sort((a, b) => b.score - a.score || a.ts - b.ts);
  }
  dailyRank(uid, dateKey = this.dateKey()) {
    const board = this.dailyBoard(dateKey);
    const idx = board.findIndex((r) => r.uid === uid);
    return idx >= 0 && idx < 100 ? idx + 1 : 0;
  }
  /**
   * 每日挑战 Top100 每小时快照（技术方案 §4.7 / §9.4）
   *
   * 正式环境由云开发定时器每小时 05 分写入 configs；本地用"首次请求即生成"模拟，
   * 同一 hourKey 生成后冻结（后续成绩不改变历史快照，最多滞后 1 小时）。
   * @param {string} dateKey
   * @param {number} hour 0–23
   */
  ensureRankSnapshot(dateKey = this.dateKey(), hour = this.currentHour()) {
    const ver = rankVer(dateKey, hour);
    const hit = this.rankSnapshots.get(ver);
    if (hit) return hit;
    const startOfHour = hourStartTs(dateKey, hour);
    const board = this.dailyBoard(dateKey, startOfHour + 3599999).slice(0, 100).map((r, i) => ({
      uidHash: r.uid.slice(0, 8),
      nickname: maskNickname(this.user(r.uid)?.nickname),
      score: r.score,
      layers: r.layers,
      perfects: r.perfects,
      rank: i + 1
    }));
    const snap = {
      ver,
      dateKey,
      hour,
      updatedAt: Math.min(this.now(), startOfHour + 3599999),
      board,
      total: board.length
    };
    this.rankSnapshots.set(ver, snap);
    return snap;
  }
  currentHour() {
    const d = new Date(this.now() + 8 * 3600 * 1e3);
    return d.getUTCHours();
  }
  /** 双倍金币每局一次：返回 false = 本局已领过（重放被拒） */
  markDoubled(uid, runId) {
    const key = `${uid}|${runId}`;
    if (this.doubled.has(key)) return false;
    this.doubled.set(key, this.now());
    return true;
  }
  /** 每局复活一次：返回 false = 本局已复活过 */
  markRevived(uid, runId) {
    const key = `${uid}|${runId}`;
    if (this.revived.has(key)) return false;
    this.revived.set(key, this.now());
    return true;
  }
  adUsage(uid, scene) {
    const key = `${uid}|${scene}|${this.dateKey()}`;
    let usage = this.ads.get(key);
    if (!usage) {
      usage = { count: 0, lastAt: 0 };
      this.ads.set(key, usage);
    }
    return usage;
  }
  /** 免费兜底剩余次数（adEnabled=false 时的主链路） */
  freeLeft(uid, scene) {
    const rule = fallbackFor(scene);
    if (!rule) return 0;
    const used = this.free.get(`${uid}|free|${scene}|${this.dateKey()}`) ?? 0;
    return Math.max(0, rule.freeDaily - used);
  }
  /** 消耗 1 次免费兜底；返回 false = 今日额度已用尽 */
  consumeFree(uid, scene) {
    if (this.freeLeft(uid, scene) <= 0) return false;
    const key = `${uid}|free|${scene}|${this.dateKey()}`;
    this.free.set(key, (this.free.get(key) ?? 0) + 1);
    return true;
  }
  /** nonce 去重：返回 false = 已用过 */
  useNonce(uid, nonce) {
    if (typeof nonce !== "string" || nonce.length < 8 || nonce.length > 64) return false;
    const key = `${uid}|${nonce}`;
    if (this.nonces.has(key)) return false;
    this.nonces.set(key, this.now());
    return true;
  }
  /** 简易频控：返回 false = 超限 */
  rateOk(uid, limit = 60, windowMs = 1e3) {
    const now = this.now();
    const list = (this.requests.get(uid) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    this.requests.set(uid, list);
    return list.length <= limit;
  }
  resetForTest() {
    this.users.clear();
    this.saves.clear();
    this.devices.clear();
    this.daily.clear();
    this.runs.clear();
    this.runList.length = 0;
    this.ads.clear();
    this.free.clear();
    this.doubled.clear();
    this.revived.clear();
    this.rankSnapshots.clear();
    this.nonces.clear();
    this.seeds.clear();
    this.requests.clear();
  }
};
function rankVer(dateKey, hour) {
  return `rank_${dateKey}_${String(Math.max(0, Math.min(23, hour))).padStart(2, "0")}`;
}
function hourStartTs(dateKey, hour) {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(4, 6));
  const d = Number(dateKey.slice(6, 8));
  return Date.UTC(y, m - 1, d, Math.max(0, Math.min(23, hour)) - 8, 0, 0, 0);
}
function maskNickname(name) {
  const s = String(name ?? "");
  if (!s) return "\u73A9\u5BB6";
  if (s.length <= 1) return s;
  return s[0] + "*".repeat(Math.min(2, s.length - 1));
}

// src/wxLogin.js
var import_node_https = require("node:https");
var WX_LOGIN_TIMEOUT_MS = 5e3;
function requestJson(url, { timeoutMs = WX_LOGIN_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const req = (0, import_node_https.request)(url, { method: "GET", timeout: timeoutMs }, (res) => {
      let body = "";
      let size = 0;
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > 32 * 1024) {
          req.destroy(Object.assign(new Error("response_too_large"), { reason: "response_too_large" }));
          return;
        }
        body += chunk;
      });
      res.on("end", () => {
        try {
          resolve({ statusCode: res.statusCode ?? 0, data: JSON.parse(body) });
        } catch {
          reject(Object.assign(new Error("bad_json"), { reason: "bad_json" }));
        }
      });
    });
    req.on("timeout", () => {
      req.destroy(Object.assign(new Error("timeout"), { reason: "timeout" }));
    });
    req.on("error", reject);
    req.end();
  });
}

// src/context.js
function createContext({
  store = new MemoryStore(),
  now = () => Date.now(),
  adEnabled = resolveAdEnabled(process.env.HOP_AD_ENABLED),
  env = process.env,
  requestJson: requestJson2 = requestJson
} = {}) {
  if (now !== store.now) store.now = now;
  return {
    store,
    now,
    adEnabled: adEnabled === true,
    /** 环境变量（云函数/本地共用）；测试可注入 */
    env,
    /** code2Session 的 HTTPS 实现；测试可注入假响应 */
    requestJson: requestJson2,
    getDaily(dateKey = store.dateKey()) {
      return store.dailySeed(dateKey);
    }
  };
}
var defaultContext = createContext();

// src/achievements.js
var ACHIEVEMENTS = CONFIG.tb_achievement.filter((row) => Number(row.mvp_enabled) === 1).map((row) => ({
  id: String(row.achievement_id),
  name: String(row.name),
  conditionType: String(row.condition_type),
  threshold: Number(row.threshold),
  rewardType: String(row.reward_type),
  rewardValue: row.reward_type === "coin" ? Number(row.reward_value) : String(row.reward_value),
  desc: String(row.desc ?? "")
}));
var SHOP_ITEMS = CONFIG.tb_shop.filter((row) => Number(row.mvp_enabled) === 1).map((row) => ({
  id: String(row.item_id),
  name: String(row.name),
  type: String(row.type),
  unlockType: String(row.unlock_type),
  /** 金币价格（role 用）或解锁层数（theme 用） */
  price: Number(row.price_or_condition),
  desc: String(row.desc ?? "")
}));
var ROLE_ITEMS = SHOP_ITEMS.filter((it) => it.type === "role");
var THEME_ITEMS = SHOP_ITEMS.filter((it) => it.type === "theme");
function themesForLayers(bestLayers) {
  const layers = Math.max(0, Math.round(Number(bestLayers) || 0));
  const out = THEME_ITEMS.filter(
    (it) => it.unlockType === "default" || layers >= it.price
  ).map((it) => it.id);
  if (!out.includes("theme_01")) out.unshift("theme_01");
  return Array.from(new Set(out));
}
function applyAchievements(store, uid, { bestLayers }) {
  const save = store.getSave(uid);
  const layers = Math.max(save.bestLayers, Math.round(Number(bestLayers) || 0));
  const claimed = [];
  let coinGranted = 0;
  const themes = themesForLayers(layers);
  for (const id of themes) {
    if (!save.themeUnlocked.includes(id)) {
      save.themeUnlocked.push(id);
      save.rev += 1;
    }
  }
  for (const a of ACHIEVEMENTS) {
    if (a.conditionType !== "best_layer") continue;
    if (layers < a.threshold) continue;
    if (save.claimedAchievements.includes(a.id)) continue;
    let coin = 0;
    if (a.rewardType === "coin") coin = store.creditCoin(uid, Number(a.rewardValue));
    else if (a.rewardType === "theme" && !save.themeUnlocked.includes(String(a.rewardValue))) {
      save.themeUnlocked.push(String(a.rewardValue));
      save.rev += 1;
    }
    save.claimedAchievements.push(a.id);
    save.rev += 1;
    coinGranted += coin;
    claimed.push({
      id: a.id,
      name: a.name,
      threshold: a.threshold,
      rewardType: a.rewardType,
      rewardValue: a.rewardValue,
      coin
    });
  }
  save.updatedAt = store.now();
  return {
    claimed,
    coinGranted,
    themeUnlocked: save.themeUnlocked.slice(),
    claimedAchievements: save.claimedAchievements.slice(),
    coin: save.coin,
    coinToday: save.coinToday
  };
}
function achievementBoard(save) {
  return ACHIEVEMENTS.map((a) => ({
    id: a.id,
    name: a.name,
    threshold: a.threshold,
    rewardType: a.rewardType,
    rewardValue: a.rewardValue,
    desc: a.desc,
    claimed: save.claimedAchievements.includes(a.id),
    reached: save.bestLayers >= a.threshold
  }));
}

// ../shared/charge.js
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
var ChargeTable = class {
  /** @param {import('./types.js').TablesLike} tables */
  constructor(tables2) {
    this.tables = tables2;
  }
  /** 蓄力毫秒取整并夹到 [0, T_MAX]（回放存的就是这个整数） */
  clampMs(tMs) {
    const max = this.tables.num("T_MAX_CHARGE_MS");
    return Math.round(clamp(tMs, 0, max));
  }
  /** 跳跃距离（毫寸） */
  distanceQ(tMs, airtimeMulMilli = 1e3) {
    const t = this.clampMs(tMs);
    return Math.round(this.tables.charge[t] * airtimeMulMilli / 1e3);
  }
  /** 归一化力度 p（毫，1000 = 1.0），由 D = 140 + 840p 反解 */
  powerMilli(tMs) {
    const t = this.clampMs(tMs);
    return Math.round((this.tables.charge[t] - 140 * Q) * 1e3 / (840 * Q));
  }
  /** 反查：飞 distanceQ 需要多少毫秒蓄力（仅调试/教学辅助） */
  chargeMsForDistanceQ(distanceQ, airtimeMulMilli = 1e3) {
    const target = Math.max(0, Math.round(distanceQ));
    const arr = this.tables.charge;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (Math.round(arr[mid] * airtimeMulMilli / 1e3) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
};

// ../shared/generator.js
var WINDOW_SIZE = 40;
var LOOKAHEAD_LAYERS = 12;
var PLATFORM_W_MAX_PX = 320;
var PlatformGenerator = class {
  constructor(seed, tables2, opts = {}) {
    this.seed = seed >>> 0;
    this.tables = tables2;
    this.keepAll = opts.keepAll ?? false;
    this.rngConsumed = 0;
    this.layers = [];
    this.windowStart = 1;
    this.hardStreak = 0;
    this.rng = mulberry32(this.seed);
    this.layers.push(this.makeStartLayer());
  }
  get lastIndex() {
    return this.windowStart + this.layers.length - 1;
  }
  get windowStartIndex() {
    return this.windowStart;
  }
  getLayer(i) {
    if (i < this.windowStart || i > this.lastIndex) return void 0;
    return this.layers[i - this.windowStart];
  }
  /** 保证 playerLayer + 前瞻 已生成；并按窗口丢弃旧层（rng 不回退） */
  ensureWindow(playerLayer) {
    while (this.lastIndex < playerLayer + LOOKAHEAD_LAYERS) this.append();
    if (this.keepAll) return;
    while (this.layers.length > WINDOW_SIZE && playerLayer - this.windowStart > 20) {
      this.layers.shift();
      this.windowStart++;
    }
  }
  generateTo(n) {
    this.ensureWindow(n - LOOKAHEAD_LAYERS);
    const layer = this.getLayer(n);
    if (!layer) throw new Error(`\u751F\u6210\u5931\u8D25\uFF1A\u7B2C ${n} \u5C42\u4E0D\u5728\u7A97\u53E3\u5185`);
    return layer;
  }
  appendLayers(n) {
    for (let k = 0; k < n; k++) this.append();
  }
  makeStartLayer() {
    const band = this.tables.bandFor(1);
    const planet = this.tables.planetFor(1);
    const baseQ = this.tables.num("PLATFORM_W_BASE") * Q;
    return {
      i: 1,
      dirDeg: 0,
      gapQ: 0,
      widthQ: Math.round(baseQ * 1150 / 1e3),
      type: "normal",
      paramAQ: 0,
      paramBQ: 0,
      xQ: 0,
      yQ: 0,
      planetId: planet.id,
      bandId: band.id,
      perfectBandMulMilli: band.perfectBandMulMilli
    };
  }
  append() {
    const i = this.lastIndex + 1;
    const band = this.tables.bandFor(i);
    const planet = this.tables.planetFor(i);
    const prev = this.layers[this.layers.length - 1];
    const rDir = this.next();
    const rGap = this.next();
    this.next();
    const rType = this.next();
    const paramA = this.next();
    const paramB = this.next();
    const dirDeg = rDir < 0.5 ? -55 : 55;
    const layerInPlanet = i - planet.from;
    let gapBaseQ = planet.gapBaseQ;
    if (planet.id === "P06" && i >= 51) {
      const cycle = Math.floor((i - 51) / 10);
      gapBaseQ = Math.round(Math.min(430 + 12 * cycle, 560) * Q);
    }
    const scaledQ = Math.round(gapBaseQ * band.gapScaleMilli / 1e3);
    const growthMilli = 1e3 + planet.gapGrowthMilli * layerInPlanet;
    let gapQ = Math.round(scaledQ * growthMilli / 1e3) + Math.round((rGap * 2 - 1) * planet.gapJitterQ);
    gapQ = this.clampGap(gapQ);
    if (prev.type === "fragile" && this.tables.bool("FRAGILE_GAP_CLAMP_ENABLED")) {
      const maxQ = this.tables.planetFor(prev.i).fragileGapMaxQ;
      gapQ = this.clampGap(Math.min(gapQ, maxQ));
    }
    const type = this.pickType(i, band, rType, prev.type);
    const typeInfo = this.tables.platformType(type);
    let widthQ = Math.round(this.tables.num("PLATFORM_W_BASE") * Q * planet.widthMulMilli / 1e3);
    widthQ = Math.round(widthQ * band.widthScaleMilli / 1e3);
    widthQ = Math.round(widthQ * typeInfo.widthMulMilli / 1e3);
    if (type === "normal" && this.tables.isPlanetFirstLayer(i)) widthQ = Math.round(widthQ * 1200 / 1e3);
    widthQ = Math.round(clamp(widthQ, this.tables.num("PLATFORM_W_MIN") * Q, PLATFORM_W_MAX_PX * Q));
    const u = unitQ(dirDeg);
    const xQ = prev.xQ + Math.round(gapQ * u.x / UNIT_MICRO);
    const yQ = prev.yQ + Math.round(gapQ * u.y / UNIT_MICRO);
    if (type === "narrow" || type === "fragile") this.hardStreak += 1;
    else this.hardStreak = 0;
    this.layers.push({
      i,
      dirDeg,
      gapQ,
      widthQ,
      type,
      paramAQ: Math.round(paramA * 1e6),
      paramBQ: Math.round(paramB * 1e6),
      xQ,
      yQ,
      planetId: planet.id,
      bandId: band.id,
      perfectBandMulMilli: band.perfectBandMulMilli
    });
  }
  pickTypeByWeight(band, r) {
    const total = band.normalW + band.narrowW + band.fragileW;
    let acc = Math.floor(r * total);
    if (acc < band.narrowW) return "narrow";
    acc -= band.narrowW;
    if (acc < band.fragileW) return "fragile";
    return "normal";
  }
  pickType(i, band, r, prevType) {
    let type = this.pickTypeByWeight(band, r);
    if (i % 5 === 0) return "milestone";
    if (this.tables.isPlanetFirstLayer(i)) return "normal";
    if (i <= 3) return "normal";
    if (band.hardStreakLimit > 0 && this.hardStreak >= band.hardStreakLimit) return "normal";
    if (prevType === "fragile") return "normal";
    if (i <= 7) return "normal";
    if (i <= 17 && type === "fragile") return "normal";
    return type;
  }
  clampGap(gapQ) {
    return Math.round(clamp(gapQ, this.tables.num("GAP_MIN") * Q, this.tables.num("GAP_MAX") * Q));
  }
  next() {
    this.rngConsumed++;
    return this.rng();
  }
};

// ../shared/judge.js
function judgeLanding(input) {
  const u = unitQ(input.dirDeg);
  const landingXQ = input.fromXQ + Math.round(input.distanceQ * u.x / UNIT_MICRO);
  const landingYQ = input.fromYQ + Math.round(input.distanceQ * u.y / UNIT_MICRO);
  const dxQ = landingXQ - input.targetXQ;
  const dyQ = landingYQ - input.targetYQ;
  const errQ = Math.round((dxQ * u.x + dyQ * u.y) / UNIT_MICRO);
  const hwQ = Math.floor(input.widthQ / 2);
  const perfectQ = Math.round(input.perfectBandQ * input.perfectBandMulMilli / 1e3);
  const softQ = Math.floor(hwQ * 8 / 10);
  let type;
  let snappedErrQ;
  const abs = Math.abs(errQ);
  if (abs <= perfectQ) type = "PERFECT";
  else if (abs <= softQ) type = "SAFE";
  else if (abs <= hwQ) type = "RISKY";
  else if (abs <= hwQ + input.snapTolQ) {
    type = "SNAPPED";
    const inner = Math.max(0, hwQ - 4 * Q);
    snappedErrQ = errQ > 0 ? inner : -inner;
  } else type = "MISS";
  return { type, errQ, snappedErrQ, landingXQ, landingYQ, hwQ, perfectQ };
}

// ../shared/score.js
var ScoreSystem = class {
  /** @param {import('./types.js').TablesLike} tables */
  constructor(tables2) {
    this.tables = tables2;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.layers = 0;
    this.coin = 0;
    this.coinToday = 0;
  }
  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.layers = 0;
    this.coin = 0;
  }
  onLand(tier, platformType) {
    if (tier === "MISS") {
      this.combo = 0;
      return;
    }
    this.layers += 1;
    this.score += this.tables.rule("SCORE_PER_LAYER");
    this.coin += this.tables.rule("COIN_PER_LAYER");
    const info = this.tables.platformType(platformType);
    this.score += info.scoreBonus;
    this.coin += info.coinBonus;
    if (tier === "PERFECT") {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.perfects += 1;
      const tierIndex = Math.min(this.combo, this.tables.combo.length);
      this.score += this.tables.combo[tierIndex - 1].perfectScore;
      this.coin += this.tables.rule("COIN_PER_PERFECT");
    }
  }
  /** 当前倍率（毫，1000 = 1.0），HUD 用 */
  multiplierMilli() {
    const tier = Math.max(1, Math.min(this.combo, this.tables.combo.length));
    return this.tables.combo[tier - 1].multiplierMilli;
  }
  /** 复活：分数保留，连击归 1 */
  onRevive() {
    this.combo = 1;
  }
  /** 本局应发金币（单局 400 封顶，再扣每日剩余额度；真正入账以服务端为准） */
  finalize() {
    let coin = Math.min(this.coin, this.tables.rule("COIN_PER_GAME_CAP"));
    const left = Math.max(0, this.tables.rule("COIN_DAILY_CAP") - this.coinToday);
    coin = Math.min(coin, left);
    return coin;
  }
};

// ../shared/replay.js
function replayRun(input) {
  const { seed, trace, revives = [], tables: tables2 } = input;
  const limit = Math.min(trace.length, input.maxJumps ?? trace.length);
  const gen = new PlatformGenerator(seed >>> 0, tables2, { keepAll: true });
  gen.ensureWindow(1);
  const chargeTable = new ChargeTable(tables2);
  const score = new ScoreSystem(tables2);
  let layerIndex = 1;
  let current = gen.getLayer(1);
  if (!current) throw new Error("\u7B2C 1 \u5C42\u7F3A\u5931");
  let playerXQ = current.xQ;
  let playerYQ = current.yQ;
  const reviveList = revives.filter((r) => r && Number.isFinite(r.layer)).map((r) => ({
    layer: Math.round(r.layer),
    type: r.type === "ticket" ? "ticket" : "ad",
    traceIndex: Number.isFinite(r.traceIndex) ? Math.round(r.traceIndex) : null
  })).sort((a, b) => (a.traceIndex ?? Infinity) - (b.traceIndex ?? Infinity) || a.layer - b.layer);
  let reviveIdx = 0;
  const applyRevive = (r) => {
    score.onRevive();
    const stand = gen.getLayer(r.layer);
    if (stand) {
      layerIndex = r.layer;
      playerXQ = stand.xQ;
      playerYQ = stand.yQ;
    }
    reviveIdx++;
  };
  let consumed = 0;
  let endReason = "trace_end";
  for (let k = 0; k < limit; k++) {
    while (reviveIdx < reviveList.length) {
      const r = reviveList[reviveIdx];
      const atTrace = r.traceIndex !== null ? r.traceIndex === k : false;
      const legacyFragile = r.traceIndex === null && r.layer === layerIndex && gen.getLayer(layerIndex)?.type === "fragile";
      if (!atTrace && !legacyFragile) break;
      applyRevive(r);
    }
    const target = gen.getLayer(layerIndex + 1);
    if (!target) {
      endReason = "layer_missing";
      break;
    }
    const chargeMs = trace[k];
    consumed++;
    const planet = tables2.planetFor(target.i);
    const distanceQ = chargeTable.distanceQ(chargeMs, planet.airtimeMulMilli);
    const res = judgeLanding({
      fromXQ: playerXQ,
      fromYQ: playerYQ,
      dirDeg: target.dirDeg,
      distanceQ,
      targetXQ: target.xQ,
      targetYQ: target.yQ,
      widthQ: target.widthQ,
      perfectBandMulMilli: target.perfectBandMulMilli,
      perfectBandQ: tables2.num("PERFECT_BAND_PX") * 1e3,
      snapTolQ: tables2.num("SNAP_TOL_PX") * 1e3
    });
    if (res.type === "MISS") {
      score.onLand("MISS", target.type);
      if (reviveIdx < reviveList.length) {
        const r = reviveList[reviveIdx];
        const nextTrace = r.traceIndex === k + 1;
        const legacy = r.traceIndex === null && r.layer === layerIndex;
        if (nextTrace || legacy) {
          applyRevive(r);
          continue;
        }
      }
      endReason = "miss";
      break;
    }
    const errQ = res.type === "SNAPPED" && res.snappedErrQ !== void 0 ? res.snappedErrQ : res.errQ;
    const u = unitQ(target.dirDeg);
    playerXQ = target.xQ + Math.round(errQ * u.x / UNIT_MICRO);
    playerYQ = target.yQ + Math.round(errQ * u.y / UNIT_MICRO);
    layerIndex = target.i;
    score.onLand(res.type, target.type);
    gen.ensureWindow(layerIndex);
  }
  return {
    landings: score.layers,
    score: score.score,
    coin: score.coin,
    perfects: score.perfects,
    maxCombo: score.maxCombo,
    endLayer: layerIndex,
    consumed,
    endReason,
    jumps: consumed
  };
}

// ../shared/trace.js
function unzigzag(v) {
  return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
}
function readVarint(bytes, pos) {
  let result = 0;
  let mult = 1;
  let i = pos;
  while (i < bytes.length) {
    const b = bytes[i++];
    result += (b & 127) * mult;
    if ((b & 128) === 0) return { value: result, next: i };
    mult *= 128;
    if (mult > 268435456) return null;
  }
  return null;
}
function base64ToBytes(b64) {
  if (typeof b64 !== "string") return [];
  if (typeof Buffer !== "undefined") return Array.from(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeTrace(b64) {
  const bytes = base64ToBytes(b64);
  const out = [];
  let pos = 0;
  let last = 0;
  while (pos < bytes.length) {
    const r = readVarint(bytes, pos);
    if (!r) break;
    last += unzigzag(r.value);
    out.push(last);
    pos = r.next;
  }
  return out;
}

// src/handlers/scoreSubmit.js
var SCORE_PER_LAYER_CAP = 90;
var SAMPLE_RATE = 100;
var TRUNCATED_REPLAY_JUMPS = 512;
function intOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}
async function main(event = {}, ctx = defaultContext) {
  const versionError = checkVersion(event);
  if (versionError) return versionError;
  const auth = requireUser(ctx, event);
  if (auth.error) return auth.error;
  const { uid } = auth;
  if (!ctx.store.rateOk(uid, 30)) return fail(5002);
  const p = event.payload ?? {};
  const mode = p.mode === "daily" ? "daily" : p.mode === "endless" ? "endless" : "";
  if (!mode) return fail(1001, { field: "mode" });
  const runId = typeof p.runId === "string" ? p.runId : "";
  if (runId.length < 8 || runId.length > 64) return fail(1001, { field: "runId" });
  const score = intOf(p.score);
  const layers = intOf(p.layers);
  const perfects = intOf(p.perfects ?? 0);
  const maxCombo = intOf(p.maxCombo ?? 0);
  const coin = intOf(p.coin ?? 0);
  const durationMs = intOf(p.durationMs);
  if (![score, layers, perfects, maxCombo, coin, durationMs].every(Number.isFinite)) {
    return fail(1001, { field: "score|layers|perfects|maxCombo|coin|durationMs" });
  }
  if (score < 0 || layers < 0 || perfects < 0 || maxCombo < 0 || coin < 0 || durationMs < 0) {
    return fail(1001, { field: "negative" });
  }
  if (perfects > layers || maxCombo > perfects) return fail(4002, { reason: "perfects" });
  if (score > (layers + 1) * SCORE_PER_LAYER_CAP) {
    return fail(4002, { reason: "score_upper_bound", max: (layers + 1) * SCORE_PER_LAYER_CAP });
  }
  if (layers > 0 && (durationMs < layers * 1200 || durationMs > layers * 6e3)) {
    return fail(4002, { reason: "duration", min: layers * 1200, max: layers * 6e3 });
  }
  if (coin > tables.rule("COIN_PER_GAME_CAP")) {
    return fail(4002, { reason: "coin_upper_bound", max: tables.rule("COIN_PER_GAME_CAP") });
  }
  if (ctx.store.hasRun(runId)) return fail(4003, { runId });
  const st = ctx.store.dailyState(uid);
  if (mode === "daily" && st.used >= st.limit) {
    return fail(4001, { daily: { used: st.used, limit: st.limit } });
  }
  const daily = ctx.getDaily();
  const seed = intOf(p.seed);
  if (mode === "daily" && !Number.isFinite(seed)) return fail(4004, { field: "seed" });
  if (mode === "daily" && seed >>> 0 !== daily.seed >>> 0) {
    return fail(4008, { dateKey: daily.dateKey, seed: daily.seed });
  }
  const runSeed = Number.isFinite(seed) ? seed >>> 0 : 0;
  const revives = Array.isArray(p.revives) ? p.revives : [];
  if (revives.length > tables.num("REVIVE_PER_GAME")) {
    return fail(1001, { field: "revives" });
  }
  for (const r of revives) {
    const layer = intOf(r?.layer);
    if (!Number.isFinite(layer) || layer < 1 || layer > Math.max(layers, 1)) {
      return fail(1001, { field: "revives.layer" });
    }
    if (r?.traceIndex !== void 0) {
      const traceIndex = intOf(r.traceIndex);
      if (!Number.isFinite(traceIndex) || traceIndex < 0 || traceIndex > layers + revives.length + 1) {
        return fail(1001, { field: "revives.traceIndex" });
      }
    }
  }
  const truncated = p.truncated === true;
  if (typeof p.trace !== "string" || p.trace.length === 0) return fail(4006, { reason: "missing" });
  const trace = decodeTrace(p.trace);
  if (trace.length === 0) return fail(4006, { reason: "decode_empty" });
  if (!truncated) {
    const minJumps = layers + revives.length;
    const maxJumps = layers + revives.length + 1;
    if (trace.length < minJumps || trace.length > maxJumps) {
      return fail(4006, { reason: "length", traces: trace.length, layers, revives: revives.length, minJumps, maxJumps });
    }
  } else if (trace.length < Math.min(layers, 1)) {
    return fail(4006, { reason: "truncated_empty" });
  }
  const needReplay = mode === "daily" || fnv1a32(`${uid}|${runId}`) % SAMPLE_RATE === 0;
  let replayOk = false;
  let replayReason = "skipped";
  if (needReplay) {
    const rep = replayRun({
      seed: runSeed,
      trace,
      revives,
      tables,
      maxJumps: truncated ? TRUNCATED_REPLAY_JUMPS : void 0
    });
    if (truncated) {
      if (rep.score > score) {
        return fail(4007, {
          reason: "sampled_ahead",
          replayed: { score: rep.score, landings: rep.landings },
          claimed: { score, layers }
        });
      }
      replayOk = false;
      replayReason = "truncated_sampled";
    } else {
      const replayCoin = Math.min(rep.coin, tables.rule("COIN_PER_GAME_CAP"));
      const mismatch = rep.landings !== layers ? "layers_mismatch" : rep.score !== score ? "score_mismatch" : replayCoin !== coin ? "coin_mismatch" : rep.perfects !== perfects ? "perfects_mismatch" : rep.maxCombo !== maxCombo ? "combo_mismatch" : "";
      if (mismatch) {
        return fail(4007, {
          reason: mismatch,
          replayed: {
            score: rep.score,
            landings: rep.landings,
            perfects: rep.perfects,
            maxCombo: rep.maxCombo,
            coin: replayCoin
          },
          claimed: { score, layers, perfects, maxCombo, coin }
        });
      }
      replayOk = true;
      replayReason = "ok";
    }
  }
  const save = ctx.store.getSave(uid);
  const isNewBest = score > save.bestScore;
  const coinGranted = ctx.store.creditCoin(uid, coin);
  save.bestScore = Math.max(save.bestScore, score);
  save.bestLayers = Math.max(save.bestLayers, layers);
  save.bestCombo = Math.max(save.bestCombo, maxCombo);
  save.runs += 1;
  save.perfectsTotal += perfects;
  const ach = applyAchievements(ctx.store, uid, { bestLayers: save.bestLayers });
  ctx.store.addRun({
    runId,
    uid,
    mode,
    dateKey: daily.dateKey,
    seed: runSeed,
    score,
    layers,
    perfects,
    maxCombo,
    coin: coinGranted,
    durationMs,
    replayOk,
    replayReason,
    accepted: true,
    ts: ctx.now()
  });
  const dailyRank = mode === "daily" ? ctx.store.dailyRank(uid) : 0;
  return ok({
    accepted: true,
    runId,
    best: save.bestScore,
    isNewBest,
    bestLayers: save.bestLayers,
    dailyRank,
    daily: { used: st.used, limit: st.limit, left: Math.max(0, st.limit - st.used) },
    coin: coinGranted,
    coinBalance: ctx.store.getSave(uid).coin,
    coinToday: ctx.store.getSave(uid).coinToday,
    achievementCoin: ach.coinGranted,
    achievements: ach.claimed,
    achievementBoard: achievementBoard(ctx.store.getSave(uid)),
    themeUnlocked: ach.themeUnlocked,
    replayOk,
    replayReason,
    sign: signScore(uid, score, runSeed)
  });
}

// src/cloudState.js
var STATE_COLLECTION = "state";
var STATE_DOC_ID = "main";
var STATE_VERSION = 1;
var MAX_STATE_BYTES = 800 * 1024;
function mapToObject(map) {
  return Object.fromEntries(map.entries());
}
function objectToMap(obj) {
  const map = /* @__PURE__ */ new Map();
  if (obj && typeof obj === "object") {
    for (const [key, value] of Object.entries(obj)) map.set(key, value);
  }
  return map;
}
function serializeStore(store) {
  return {
    users: mapToObject(store.users),
    saves: mapToObject(store.saves),
    devices: mapToObject(store.devices),
    daily: mapToObject(store.daily),
    runs: mapToObject(store.runs),
    runList: store.runList.slice(),
    ads: mapToObject(store.ads),
    free: mapToObject(store.free),
    nonces: mapToObject(store.nonces),
    seeds: mapToObject(store.seeds),
    doubled: mapToObject(store.doubled),
    revived: mapToObject(store.revived),
    rankSnapshots: mapToObject(store.rankSnapshots)
  };
}
function hydrateStore(store, state) {
  const data = state && typeof state === "object" ? state : {};
  store.users = objectToMap(data.users);
  store.saves = objectToMap(data.saves);
  store.devices = objectToMap(data.devices);
  store.daily = objectToMap(data.daily);
  store.runList = Array.isArray(data.runList) ? data.runList.slice() : [];
  store.runs = new Map(store.runList.map((run) => [run.runId, run]));
  store.ads = objectToMap(data.ads);
  store.free = objectToMap(data.free);
  store.nonces = objectToMap(data.nonces);
  store.seeds = objectToMap(data.seeds);
  store.doubled = objectToMap(data.doubled);
  store.revived = objectToMap(data.revived);
  store.rankSnapshots = objectToMap(data.rankSnapshots);
  store.requests = /* @__PURE__ */ new Map();
  return store;
}
function stateBytes(store) {
  return Buffer.byteLength(JSON.stringify(serializeStore(store)));
}
function compactStore(store, maxBytes = MAX_STATE_BYTES) {
  if (stateBytes(store) <= maxBytes) return store;
  const keepRuns = (count) => {
    store.runList = store.runList.slice(-count);
    store.runs = new Map(store.runList.map((run) => [run.runId, run]));
  };
  const keepSnapshots = (count) => {
    const entries = Array.from(store.rankSnapshots.entries()).sort((a, b) => String(a[0]).localeCompare(String(b[0]))).slice(-count);
    store.rankSnapshots = new Map(entries);
  };
  const keepNonces = (count) => {
    const entries = Array.from(store.nonces.entries()).sort((a, b) => Number(a[1]) - Number(b[1])).slice(-count);
    store.nonces = new Map(entries);
  };
  keepRuns(800);
  keepSnapshots(48);
  keepNonces(1500);
  if (stateBytes(store) <= maxBytes) return store;
  keepRuns(200);
  keepSnapshots(24);
  keepNonces(300);
  return store;
}
async function loadStore(db, store = new MemoryStore()) {
  try {
    const res = await db.collection(STATE_COLLECTION).doc(STATE_DOC_ID).get();
    const payload = res?.data?.state;
    if (payload) hydrateStore(store, payload);
    return { ok: true, found: Boolean(payload) };
  } catch (err) {
    console.warn("[cloud] \u8BFB\u53D6 state \u5931\u8D25\uFF0C\u6309\u7A7A\u5B58\u6863\u542F\u52A8", err?.errCode ?? err?.message ?? err);
    return { ok: false, found: false, error: err };
  }
}
async function saveStore(db, store) {
  compactStore(store);
  const payload = {
    version: STATE_VERSION,
    updatedAt: Date.now(),
    state: serializeStore(store)
  };
  const write = () => db.collection(STATE_COLLECTION).doc(STATE_DOC_ID).set({ data: payload });
  try {
    await write();
    return { ok: true, bytes: Buffer.byteLength(JSON.stringify(payload.state)) };
  } catch (err) {
    if (typeof db.createCollection === "function") {
      try {
        await db.createCollection(STATE_COLLECTION);
        await write();
        return { ok: true, bytes: Buffer.byteLength(JSON.stringify(payload.state)), created: true };
      } catch (retryErr) {
        console.error("[cloud] \u5199 state \u5931\u8D25", retryErr?.errCode ?? retryErr?.message ?? retryErr);
        return { ok: false, error: retryErr };
      }
    }
    console.error("[cloud] \u5199 state \u5931\u8D25", err?.errCode ?? err?.message ?? err);
    return { ok: false, error: err };
  }
}

// src/cloudContext.js
var instanceContext = null;
var sdkPromise = null;
function getCloudContext() {
  if (!instanceContext) instanceContext = createContext();
  return instanceContext;
}
async function defaultLoadSdk() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    try {
      const mod = await import("wx-server-sdk");
      const cloud = mod.default ?? mod;
      cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
      return { cloud, db: cloud.database() };
    } catch (err) {
      console.warn("[cloud] wx-server-sdk \u4E0D\u53EF\u7528\uFF0C\u4F7F\u7528\u8FDB\u7A0B\u5185\u5B58 store", err?.message ?? err);
      return null;
    }
  })();
  return sdkPromise;
}
function createCloudMain(handler, { loadSdk = defaultLoadSdk } = {}) {
  return async function main3(event = {}, context = {}) {
    const userInfo = event && event.userInfo || {};
    const wxContext = {
      openid: String(userInfo.openId || userInfo.openid || context.OPENID || ""),
      appid: String(userInfo.appId || userInfo.appid || ""),
      requestId: String(context.requestID || context.requestId || "")
    };
    const sdk = await loadSdk();
    if (!sdk) {
      const ctx2 = getCloudContext();
      return handler(event, { ...ctx2, wxContext });
    }
    if (typeof sdk.cloud?.getWXContext === "function") {
      try {
        const wx = sdk.cloud.getWXContext() || {};
        wxContext.openid = String(wx.OPENID || wx.openid || wxContext.openid);
        wxContext.appid = String(wx.APPID || wx.appid || wxContext.appid);
      } catch {
      }
    }
    const store = new MemoryStore();
    await loadStore(sdk.db, store);
    const ctx = createContext({ store });
    try {
      return await handler(event, { ...ctx, wxContext });
    } finally {
      const saved = await saveStore(sdk.db, store);
      if (!saved.ok) console.error("[cloud] state \u5199\u56DE\u5931\u8D25\uFF0C\u672C\u8BF7\u6C42\u7ED3\u679C\u4ECD\u8FD4\u56DE");
    }
  };
}
function cloudMain(handler) {
  return createCloudMain(handler);
}

// cloudfunctions/scoreSubmit/index.js
var main2 = cloudMain(main);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  main
});
