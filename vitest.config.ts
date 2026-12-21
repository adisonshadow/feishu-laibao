import { defineConfig } from 'vitest/config';

// 单独于 Vite 前端配置：单元测试不依赖 web/ 目录是否存在。
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
