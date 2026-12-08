import { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

export type StudyVisualData = { id: string; title: string } & (
  | { kind: 'diagram'; nodes: string[]; edges: [number, number][] }
  | { kind: 'plot'; data_url: string }
);

export function StudyVisual({ data, theme, close }: {
  data: StudyVisualData;
  theme: 'light' | 'dark';
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    setImage('');
    setFailed(false);
    if (data.kind !== 'diagram') return;
    let current = true;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme === 'dark' ? 'dark' : 'base',
      themeVariables: { primaryColor: theme === 'dark' ? '#423573' : '#eee8ff', lineColor: '#8f71d5' },
      flowchart: { htmlLabels: false },
      suppressErrorRendering: true,
    });
    const source = [
      'flowchart TD',
      ...data.nodes.map((label, i) => `n${i}["${label.replace(/[\u0000-\u001f"<>#&]/g, ' ')}"]`),
      ...data.edges.map(([from, to]) => `n${from} --> n${to}`),
    ].join('\n');
    void mermaid.render(`study-visual-${data.id}`, source).then(({ svg }) => {
      if (current) setImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [data, theme]);

  const source = data.kind === 'plot' ? data.data_url : image;
  return (
    <dialog
      ref={dialog}
      className="modal-card batch-dialog"
      aria-labelledby="study-visual-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
    >
      <div className="toolbar-row">
        <h3 id="study-visual-title">{data.title}</h3>
        <button className="btn" type="button" onClick={close}>关闭</button>
      </div>
      {source && <img className="study-visual-img" src={source} alt={data.title} />}
      {failed && data.kind === 'diagram' && (
        <ul className="batch-feedback">
          {data.edges.map(([from, to], i) => <li key={i}>{data.nodes[from]} → {data.nodes[to]}</li>)}
          {!data.edges.length && data.nodes.map((node, i) => <li key={i}>{node}</li>)}
        </ul>
      )}
      {!source && !failed && <span role="status">正在绘制…</span>}
    </dialog>
  );
}
