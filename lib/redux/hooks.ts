import { useDispatch, useSelector, useStore } from "react-redux";
import type { AppDispatch, AppStore, RootState } from "./store";

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
export const useReduxStore = useStore.withTypes<AppStore>();

export const useAuth = () => useAppSelector((s) => s.auth);
