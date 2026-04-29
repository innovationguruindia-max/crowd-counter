import { createContext, useContext, useReducer } from 'react';

export const MODES = {
  STATIC: 'static',
  PANORAMIC: 'panoramic',
  LIVE: 'live',
};

const initialState = {
  mode: MODES.STATIC,
  modelLoaded: false,
  modelLoading: false,
  modelProgress: 0,
  isDetecting: false,
  isPaused: false,
  count: 0,
  liveStats: { entryCount: 0, exitCount: 0, total: 0, inFrame: 0 },
  detections: [],
  facingMode: 'environment',
};

function reducer(state, action) {
  switch (action.type) {
    case 'SET_MODE': return { ...state, mode: action.payload };
    case 'MODEL_LOADING': return { ...state, modelLoading: true, modelLoaded: false };
    case 'MODEL_PROGRESS': return { ...state, modelProgress: action.payload };
    case 'MODEL_LOADED': return { ...state, modelLoaded: true, modelLoading: false, modelProgress: 1 };
    case 'SET_DETECTING': return { ...state, isDetecting: action.payload };
    case 'TOGGLE_PAUSE': return { ...state, isPaused: !state.isPaused };
    case 'SET_COUNT': return { ...state, count: action.payload };
    case 'SET_LIVE_STATS': return { ...state, liveStats: action.payload, count: action.payload.total };
    case 'SET_DETECTIONS': return { ...state, detections: action.payload };
    case 'RESET_COUNT':
      return { ...state, count: 0, detections: [], liveStats: initialState.liveStats };
    case 'TOGGLE_CAMERA':
      return {
        ...state,
        facingMode: state.facingMode === 'environment' ? 'user' : 'environment',
      };
    default: return state;
  }
}

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppStore() {
  return useContext(AppContext);
}
