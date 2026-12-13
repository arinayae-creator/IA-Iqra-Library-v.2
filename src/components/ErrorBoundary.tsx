import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled error:', error, errorInfo);
  }

  public handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public handleClearCacheAndGoHome = () => {
    const cachedUiKeys = [
      'iab_sys_screen_settings',
      'iab_sys_library_settings',
      'iab_opac_settings',
      'iab_sys_storage_locations',
      'iab_sys_resource_types',
      'iab_sys_branches',
    ];
    try {
      for (const key of cachedUiKeys) {
        window.localStorage?.removeItem(key);
      }
    } catch {
      // Ignore storage access errors in restricted WebViews
    }
    this.setState({ hasError: false, error: null });
    try {
      window.location.assign('/opac/home');
    } catch {
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      const errorLabel = this.state.error
        ? `${this.state.error.name || 'Error'}: ${this.state.error.message || 'Unknown error'}`
        : null;
      return (
        <div className="p-6 my-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-2xl text-center space-y-4 max-w-lg mx-auto shadow-sm">
          <div className="inline-flex p-3 bg-amber-100 dark:bg-amber-900/45 text-amber-700 dark:text-amber-300 rounded-2xl">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {this.props.fallbackTitle || 'พบปัญหาในการแสดงผลส่วนนี้'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              ระบบป้องกันหน้าจอขาว (White Screen) ทำงานอัตโนมัติแล้ว คุณสามารถกดปุ่มด้านล่างเพื่อลองใหม่อีกครั้ง
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition shadow-sm cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>ลองใหม่อีกครั้ง</span>
            </button>
            <button
              type="button"
              onClick={this.handleClearCacheAndGoHome}
              className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span>กลับหน้าหลัก / ล้างแคช</span>
            </button>
          </div>
          {errorLabel && (
            <details className="text-left pt-2 border-t border-amber-200/70 dark:border-amber-800/60">
              <summary className="text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 cursor-pointer select-none">
                รายละเอียดข้อผิดพลาด
              </summary>
              <p className="mt-1.5 text-[11px] font-mono break-words text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-900/70 rounded-lg p-2.5 border border-amber-200/60 dark:border-amber-900/60">
                {errorLabel}
              </p>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
