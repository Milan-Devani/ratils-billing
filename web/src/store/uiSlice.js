import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  sidebarCollapsed: false,
  mobileDrawerOpen: false,
  commandPaletteOpen: false,
  accountModalOpen: false,
  toasts: [],
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    toggleSidebar(state) {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },
    setMobileDrawerOpen(state, action) {
      state.mobileDrawerOpen = Boolean(action.payload);
    },
    setCommandPaletteOpen(state, action) {
      state.commandPaletteOpen = Boolean(action.payload);
    },
    setAccountModalOpen(state, action) {
      state.accountModalOpen = Boolean(action.payload);
    },
    pushToast(state, action) {
      const id = action.payload.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      state.toasts.push({
        id,
        type: action.payload.type || 'info',
        title: action.payload.title || '',
        message: action.payload.message || '',
      });
    },
    dismissToast(state, action) {
      state.toasts = state.toasts.filter((t) => t.id !== action.payload);
    },
  },
});

export const {
  toggleSidebar,
  setMobileDrawerOpen,
  setCommandPaletteOpen,
  setAccountModalOpen,
  pushToast,
  dismissToast,
} = uiSlice.actions;

export default uiSlice.reducer;
