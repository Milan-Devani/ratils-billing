import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { apiClient, setAuthToken, getAuthToken } from '../lib/api';

export const restoreSession = createAsyncThunk('auth/restoreSession', async (_, { rejectWithValue }) => {
  try {
    const res = await apiClient.get('/auth/me');
    return res.data.data;
  } catch (err) {
    setAuthToken('');
    return rejectWithValue(err.message);
  }
});

export const loginUserThunk = createAsyncThunk(
  'auth/loginUser',
  async ({ username, password }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post('/auth/login', { username, password });
      const payload = res.data.data;
      if (payload?.token) {
        setAuthToken(payload.token);
      }
      return payload;
    } catch (err) {
      return rejectWithValue(err.message || 'Invalid username or password.');
    }
  }
);

export const logoutUserThunk = createAsyncThunk('auth/logoutUser', async () => {
  try {
    await apiClient.post('/auth/logout');
  } catch {
    // Clear local session regardless of network state
  } finally {
    setAuthToken('');
  }
});

const initialState = {
  user: null,
  shop: null,
  status: getAuthToken() ? 'checking' : 'checking',
  loginLoading: false,
  loginError: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearLoginError(state) {
      state.loginError = null;
    },
    forceSignedOut(state) {
      state.user = null;
      state.status = 'unauthenticated';
    },
    updateShopSnapshot(state, action) {
      state.shop = { ...(state.shop || {}), ...(action.payload || {}) };
    },
    updateUserSnapshot(state, action) {
      if (state.user) {
        state.user = { ...state.user, ...(action.payload || {}) };
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(restoreSession.pending, (state) => {
        if (state.status !== 'authenticated') {
          state.status = 'checking';
        }
      })
      .addCase(restoreSession.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.shop = action.payload.shop;
        state.status = 'authenticated';
      })
      .addCase(restoreSession.rejected, (state) => {
        state.user = null;
        state.status = 'unauthenticated';
      })
      .addCase(loginUserThunk.pending, (state) => {
        state.loginLoading = true;
        state.loginError = null;
      })
      .addCase(loginUserThunk.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.user = action.payload.user;
        state.shop = action.payload.shop;
        state.status = 'authenticated';
      })
      .addCase(loginUserThunk.rejected, (state, action) => {
        state.loginLoading = false;
        state.loginError = action.payload || 'Sign-in failed.';
        state.status = 'unauthenticated';
      })
      .addCase(logoutUserThunk.fulfilled, (state) => {
        state.user = null;
        state.status = 'unauthenticated';
      });
  },
});

export const { clearLoginError, forceSignedOut, updateShopSnapshot, updateUserSnapshot } = authSlice.actions;
export default authSlice.reducer;
