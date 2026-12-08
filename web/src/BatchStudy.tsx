import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CourseFile, TeachingModeKey } from './types';
import type { BatchDraft, useBatchDraft } from './useBatchDraft';

type DraftController = ReturnType<typeof useBatchDraft>;

export function BatchDraftStatus({ batch, disabled }: { batch: DraftController; disabled?: boolean }) {
  const { status } = batch;
  if (status === 'saved' && !batch.draft) return null;
  const labels = { loading: '正在读取草稿…', saving: '正在保存…', saved: '草稿已保存', error: '草稿保存或读取失败', conflict: '另一窗口修改了草稿' };
  return (
    <div className="batch-save">
      <span role="status">{labels[status]}</span>
      {status === 'error' && <button className="btn" type="button" disabled={disabled} onClick={batch.retry}>重试</button>}
      {status === 'conflict' && (
        <>
          <button className="btn" type="button" disabled={disabled} onClick={() => batch.resolve(true)}>保留当前输入</button>
          <button className="btn" type="button" disabled={disabled} onClick={() => batch.resolve(false)}>载入另一版本</button>
        </>
      )}
    </div>
  );
}

export function BatchTreeChevron({ label, open, size, interactive }: {
  label: string;
  open: boolean;
  size: number;
  interactive: boolean;
}) {
  const icon = <ChevronRight size={size} className={`chevron-icon ${open ? 'open' : ''}`} />;
  return interactive ? (
    <button
      className="batch-expand"
      type="button"
      aria-label={`${open ? '收起' : '展开'} ${label}`}
      aria-expanded={open}
    >
      {icon}
    </button>
  ) : icon;
}

export function BatchSelectionCheckbox({
  label,
  checked,
  partial,
  onChange,
}: {
  label: string;
  checked: boolean;
  partial: boolean;
  onChange: () => void;
}) {
  return (
    <input
      type="checkbox"
      className="batch-checkbox"
      aria-label={label}
      title={label}
      checked={checked}
      ref={(element) => {
        if (element) element.indeterminate = partial;
      }}
      onClick={(event) => event.stopPropagation()}
      onChange={onChange}
    />
  );
}

export function BatchStudyDialog({
  open,
  files,
  missingFiles,
  modes,
  draft,
  batch,
  canMessage,
  onBack,
  onSubmit,
}: {
  open: boolean;
  files: CourseFile[];
  missingFiles: string[];
  modes: ReadonlyArray<{ key: TeachingModeKey; label: string; tip: string }>;
  draft: BatchDraft;
  batch: DraftController;
  canMessage: boolean;
  onBack: () => void;
  onSubmit: (
    request: string,
    mode: TeachingModeKey,
    reportFailure: (message: string, manualPrompt?: string) => void,
  ) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const requestField = useRef<HTMLTextAreaElement>(null);
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [manualPrompt, setManualPrompt] = useState('');
  const { request, mode } = draft;

  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return;
    element.showModal();
    requestField.current?.focus();
    return () => element.close();
  }, [open]);

  const clearFeedback = () => {
    setFeedback('');
    setManualPrompt('');
  };

  const submit = async () => {
    if (!request.trim() || !files.length || sending.current) return;
    sending.current = true;
    setPending(true);
    clearFeedback();
    try {
      await onSubmit(request.trim(), mode, (message, prompt) => {
        setFeedback(message);
        setManualPrompt(prompt ?? '');
      });
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="modal-card batch-dialog"
      aria-labelledby="batch-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!sending.current) onBack();
      }}
    >
      <div className="batch-dialog-form">
        <div className="toolbar-row">
          <h3 id="batch-dialog-title">批量学习</h3>
          <button className="btn" type="button" onClick={onBack} disabled={pending}>
            返回选择
          </button>
        </div>
        <details className="batch-file-details">
          <summary>已选 {files.length} 份课件</summary>
          {files.length > 0 && (
            <ul>{files.map((file) => <li key={file.abs_path}>{file.rel_path}</li>)}</ul>
          )}
        </details>
        {missingFiles.length > 0 && (
          <details className="batch-file-details">
            <summary>{missingFiles.length} 份课件已移动或删除</summary>
            <ul>{missingFiles.map((path) => <li key={path}>{path}</li>)}</ul>
            <button
              className="btn"
              type="button"
              disabled={pending}
              onClick={() => batch.update({ ...draft, paths: files.map((file) => file.rel_path) })}
            >
              从清单移除
            </button>
          </details>
        )}
        <div>
          <label className="field-label" htmlFor="batch-request">想对这些课件做什么？</label>
          <textarea
            id="batch-request"
            ref={requestField}
            className="textarea"
            placeholder="例如：帮我复习这些课件中的知识点，梳理它们之间的联系。"
            value={request}
            disabled={pending}
            onChange={(event) => {
              batch.update({ ...draft, request: event.target.value });
              clearFeedback();
            }}
          />
        </div>
        <div>
          <span id="batch-mode-label" className="field-label">讲解模式</span>
          <div className="mode-bar" role="group" aria-labelledby="batch-mode-label">
            {modes.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`mode-chip ${mode === item.key ? 'active' : ''}`}
                aria-pressed={mode === item.key}
                title={item.tip}
                disabled={pending}
                onClick={() => {
                  batch.update({ ...draft, mode: item.key });
                  clearFeedback();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {feedback && <p className="batch-feedback" role="status">{feedback}</p>}
        {manualPrompt && <textarea className="textarea" aria-label="完整指令" readOnly value={manualPrompt} />}
        <BatchDraftStatus batch={batch} disabled={pending} />
        <div className="batch-dialog-actions">
          <button className="btn btn-primary" type="button" onClick={() => void submit()} disabled={!files.length || !request.trim() || pending || batch.status === 'conflict'}>
            {pending ? '处理中…' : canMessage ? '发送到左侧聊天' : '复制指令'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
