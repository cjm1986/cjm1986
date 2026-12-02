'use strict';
// 构建面板里的可选项：默认关闭；勾选后构建结束自动检测一次，只打印结果与写报告，绝不让构建失败。
exports.configs = {
  '*': {
    hooks: './hooks.js',
    options: {
      postBuildCheck: {
        label: 'AutoAtlas：构建后检测双重打包',
        description: '构建完成后检查自动图集成员是否仍保留原图/原纹理，结果写到 autoatlas-report/（不会修改任何资源）',
        default: false,
        render: { ui: 'ui-checkbox' }
      }
    }
  }
};
