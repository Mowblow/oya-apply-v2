import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Something went wrong while loading your data.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = parsed.error;
        }
      } catch {
        if (this.state.message) friendly = this.state.message;
      }

      return (
        <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[var(--oya-surface)] rounded-[20px] p-6 border border-[var(--oya-border)]">
            <h1 className="font-heading text-xl text-[var(--oya-text)] mb-2">Unable to load page</h1>
            <p className="text-[var(--oya-muted)] mb-5">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[48px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-base px-5 py-3"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
