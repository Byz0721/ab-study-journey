import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles.css';
import AppView from './App';

interface ErrState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrState> {
  state: ErrState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrState {
    return { hasError: true, message: error?.message || String(error) };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            height: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: '#f2f1f6',
            color: '#171520',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 440,
              padding: 24,
              borderRadius: 18,
              background: 'rgba(255,255,255,0.88)',
              border: '1px solid rgba(91,69,217,0.2)',
              boxShadow: '0 16px 40px rgba(24,18,48,0.12)',
            }}
          >
            <h3 style={{ margin: '0 0 8px' }}>界面渲染遇到临时异常</h3>
            <p style={{ fontSize: 13, color: '#534e66', margin: '0 0 14px', wordBreak: 'break-word' }}>
              {this.state.message}
            </p>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              style={{
                padding: '8px 16px',
                borderRadius: 10,
                border: 'none',
                background: '#5b45d9',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              重新恢复工作台
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AppView />
    </ErrorBoundary>
  </React.StrictMode>,
);
