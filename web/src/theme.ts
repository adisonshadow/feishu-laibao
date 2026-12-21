import type { ThemeConfig } from 'antd';

export const FONT_SANS =
  '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", "Segoe UI", system-ui, -apple-system, sans-serif';

export const themeConfig: ThemeConfig = {
  cssVar: { prefix: 'fspm' },
  token: {
    colorPrimary: '#335CFF',
    colorInfo: '#335CFF',
    colorSuccess: '#12B76A',
    colorWarning: '#F59E0B',
    colorError: '#F26B5B',
    colorText: '#0E1A32',
    colorTextSecondary: '#5B6B85',
    colorTextTertiary: '#8794A9',
    colorTextQuaternary: '#A7B2C4',
    colorBorder: '#D8DFEC',
    colorBorderSecondary: '#E9EDF5',
    colorBgLayout: '#F4F6FA',
    colorBgContainer: '#FFFFFF',
    colorBgElevated: '#FFFFFF',
    colorFillAlter: '#F7F9FC',
    colorFillSecondary: '#F1F4F9',
    colorFillTertiary: '#F6F8FB',
    borderRadius: 12,
    borderRadiusLG: 18,
    borderRadiusSM: 9,
    controlHeight: 40,
    controlHeightLG: 46,
    controlHeightSM: 32,
    fontFamily: FONT_SANS,
    fontSize: 14,
    lineHeight: 1.6,
    boxShadow: '0 10px 32px -16px rgba(15, 27, 51, 0.22)',
    boxShadowSecondary: '0 18px 44px -18px rgba(15, 27, 51, 0.26), 0 2px 6px rgba(15, 27, 51, 0.05)',
    motionDurationMid: '0.18s',
    wireframe: false,
  },
  components: {
    Button: {
      fontWeight: 600,
      primaryShadow: '0 10px 20px -10px rgba(51, 92, 255, 0.65)',
      defaultShadow: 'none',
      dangerShadow: '0 10px 20px -10px rgba(242, 107, 91, 0.55)',
      paddingInline: 16,
      contentFontSize: 14,
    },
    Input: {
      activeShadow: '0 0 0 3px rgba(51, 92, 255, 0.13)',
      hoverBorderColor: '#7D96FF',
      activeBorderColor: '#335CFF',
      paddingInline: 13,
    },
    InputNumber: {
      activeShadow: '0 0 0 3px rgba(51, 92, 255, 0.13)',
      hoverBorderColor: '#7D96FF',
      activeBorderColor: '#335CFF',
    },
    Select: {
      optionSelectedBg: '#EEF2FF',
      optionSelectedColor: '#2449E6',
      optionActiveBg: '#F5F7FF',
      controlOutline: 'rgba(51, 92, 255, 0.13)',
    },
    Modal: {
      contentBg: '#FFFFFF',
      headerBg: '#FFFFFF',
      titleFontSize: 18,
      borderRadiusLG: 22,
    },
    Drawer: {
      colorBgElevated: '#FFFFFF',
    },
    Table: {
      headerBg: 'transparent',
      headerColor: '#738199',
      headerSplitColor: 'transparent',
      rowHoverBg: '#F7F9FF',
      borderColor: '#EDF0F6',
      cellPaddingBlock: 15,
      cellPaddingInline: 14,
      headerBorderRadius: 0,
      footerBg: 'transparent',
    },
    Tooltip: {
      colorBgSpotlight: '#0B1424',
      borderRadius: 10,
    },
    Switch: {
      handleSize: 18,
      trackHeight: 22,
      trackMinWidth: 42,
    },
    Segmented: {
      itemSelectedBg: '#FFFFFF',
      itemSelectedColor: '#2449E6',
      trackBg: '#F1F4F9',
      trackPadding: 4,
      borderRadius: 12,
      borderRadiusSM: 9,
    },
    Message: {
      contentBg: '#FFFFFF',
      contentPadding: '10px 16px',
    },
    Notification: {
      borderRadiusLG: 18,
    },
    Popover: {
      borderRadiusLG: 16,
    },
  },
};
