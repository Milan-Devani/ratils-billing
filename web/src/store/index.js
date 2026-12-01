import { configureStore } from '@reduxjs/toolkit';
import authReducer, { forceSignedOut } from './authSlice';
import uiReducer, { pushToast } from './uiSlice';
import { registerUnauthorizedHandler } from '../lib/api';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    ui: uiReducer,
  },
});

registerUnauthorizedHandler(() => {
  const wasLoggedIn = store.getState().auth.status === 'authenticated';
  store.dispatch(forceSignedOut());
  if (wasLoggedIn) {
    store.dispatch(
      pushToast({
        type: 'warning',
        title: 'Session Expired',
        message: 'Please sign in again to continue.',
      })
    );
  }
});
