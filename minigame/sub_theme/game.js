/**
 * sub_theme 分包入口（W7b）
 *
 * 微信小游戏要求每个分包根目录下有 game.js，否则开发者工具编译直接报
 * 「未找到 subpackages[0].root 对应的 .../game.js」。这里保留一个最小入口：
 * 分包当前只承载主题清单（manifest.json），加载完成后主包可按需读取。
 *
 * 说明：分包加载由主包 minigame/src/platform.ts 里的 wx.loadSubpackage 触发，
 * 本文件不参与主循环，也不依赖 DOM。
 */

module.exports = {
  name: 'sub_theme',
  /** 主题清单文件名（主包加载分包后可用 wx.getFileSystemManager 读取） */
  manifestFile: 'sub_theme/manifest.json',
};
