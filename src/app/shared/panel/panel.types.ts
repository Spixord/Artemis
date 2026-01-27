export type PanelPosition = 'top' | 'bottom' | 'left' | 'right' | 'static';
export type PanelVariant = 'toolbar' | 'statusbar' | 'sidebar' | 'floating';
export type PanelSize = 'sm' | 'md' | 'lg';

export interface PanelTab {
  id: string;
  label?: string;
  icon?: string;
  disabled?: boolean;
  noTheme?: boolean;
  iconName?: string;
  badge?: string | number;
  type?: 'tab' | 'dropdown';
  children?: PanelTabDropdownItem[];
}

export interface PanelTabDropdownItem {
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  action?: () => void;
  shortcut?: string;
  separator?: boolean;
  children?: PanelTabDropdownItem[];
}

export interface PanelConfig {
  position: PanelPosition;
  variant?: PanelVariant;
  size?: PanelSize;
  collapsible?: boolean;
  resizable?: boolean;
  zIndex?: number;
}

export interface PanelActionItem {
  id?: string;
  label: string;
  icon?: string;
  action: () => void;
  disabled?: boolean;
  shortcut?: string;
}

export interface PanelTabsTheme {
  tab?: {
    base?: string;
    active?: string;
    inactive?: string;
    disabled?: string;
    hover?: string;
  };
  badge?: {
    base?: string;
  };
}
