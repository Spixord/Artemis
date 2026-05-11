export type PanelPosition = 'top' | 'bottom' | 'left' | 'right' | 'static';
export type PanelVariant = 'toolbar' | 'statusbar' | 'sidebar' | 'floating';
export type PanelSize = 'sm' | 'md' | 'lg';

export type PanelTab = {
  id: string;
  label?: string;
  icon?: string;
  disabled?: boolean;
  noTheme?: boolean;
  iconName?: string;
  badge?: string | number;
  type?: 'tab' | 'dropdown';
  children?: PanelTabDropdownItem[];
};

export type PanelTabDropdownItem = {
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  action?: () => void;
  shortcut?: string;
  separator?: boolean;
  children?: PanelTabDropdownItem[];
};

export type PanelConfig = {
  position: PanelPosition;
  variant?: PanelVariant;
  size?: PanelSize;
  collapsible?: boolean;
  resizable?: boolean;
  zIndex?: number;
};

export type PanelActionItem = {
  id?: string;
  label: string;
  icon?: string;
  action: () => void;
  disabled?: boolean;
  shortcut?: string;
};

export type PanelTabsTheme = {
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
};
