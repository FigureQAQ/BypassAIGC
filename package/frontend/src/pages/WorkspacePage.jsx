import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Feather, Layers, Repeat, Wand2, Activity,
  RefreshCw,
  Check,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  FileText,
  History,
  KeyRound,
  Loader2,
  Play,
  Search,
  Settings2,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_URL, DEFAULT_MODEL, getSavedUrl, getSavedModel, optimizationAPI, wordFormatterAPI } from '../api';
import { formatElapsed } from '../formatElapsed';
import ThemeToggle from '../ThemeToggle';

const MODES = [
  { id: 'paper_polish', title: '降低 AIGC 率', description: '降低机器生成痕迹，保持原意与结构。', accent: 'blue' },
  { id: 'paper_enhance', title: '降低重复率', description: '重组表达，减少重复与相似表述。', accent: 'violet' },
  { id: 'paper_polish_enhance', title: 'AIGC 率 + 重复率', description: '同时处理两项指标，适合论文和长文。', accent: 'cyan', recommended: true },
  { id: 'emotion_polish', title: '仅润色', description: '优化语句、语气和阅读流畅度。', accent: 'amber' },
];

const getSavedConfig = () => ({
  apiKey: localStorage.getItem('userApiKey') || '',
  baseUrl: getSavedUrl(),
  model: getSavedModel(),
});

const getSavedMode = () => localStorage.getItem('processingMode') || 'paper_polish_enhance';

const errorText = (error) => error?.response?.data?.detail || error?.message || '请求失败，请检查网络和 API 配置';

const statusText = (status) => ({
  completed: '已完成',
  processing: '处理中',
  queued: '排队中',
  failed: '失败',
  stopped: '已停止',
}[status] || status || '未知');

function WorkspacePage({ theme, onToggleTheme }) {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const dragDepth = useRef(0);
  const connectionTest = useRef(null);
  const [inputMode, setInputMode] = useState('text');
  const [text, setText] = useState(() => {
    try { return sessionStorage.getItem('workspaceDraft') || ''; }
    catch { return ''; }
  });
  const pendingDraft = useRef('');
  useEffect(() => () => {
    if (!pendingDraft.current) return;
    try { sessionStorage.setItem('workspaceDraft', pendingDraft.current); } catch { /* Storage unavailable. */ }
  }, []);
  const [draftStatus, setDraftStatus] = useState('');
  useEffect(() => {
    pendingDraft.current = text;
    const save = () => {
      try {
        if (text) sessionStorage.setItem('workspaceDraft', text);
        else sessionStorage.removeItem('workspaceDraft');
        setDraftStatus(text ? '草稿已暂存到此标签页' : '');
      } catch { setDraftStatus('无法暂存，请自行备份'); }
    };
    if (!text) { save(); return; }
    setDraftStatus('正在暂存…');
    const timer = setTimeout(save, 350);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', save);

    };
  }, [text]);
  const [file, setFile] = useState(null);
  const [draggingFile, setDraggingFile] = useState(false);
  const [processingMode, setProcessingMode] = useState(getSavedMode);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(() => {
    try { return sessionStorage.getItem('workspaceTask'); }
    catch { return null; }
  });
  const [taskLink, setTaskLink] = useState(activeSession);
  const [offline, setOffline] = useState(false);
  const trackTask = (id) => {
    setActiveSession(id);
    setOffline(false);
    if (id) setTaskLink(id);
    try {
      if (id) sessionStorage.setItem('workspaceTask', id);
      else sessionStorage.removeItem('workspaceTask');
    } catch { /* Tracking still works until navigation. */ }
  };
  const [progress, setProgress] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const keyInput = useRef(null);
  const [showKey, setShowKey] = useState(false);
  const [config, setConfig] = useState(getSavedConfig);
  const [apiStatus, setApiStatus] = useState('idle');
  useEffect(() => { localStorage.removeItem('validatedApiConfig'); }, []);
  const [models, setModels] = useState([]);
  const [modelStatus, setModelStatus] = useState('idle');
  const [connectionError, setConnectionError] = useState('');
  const [modelError, setModelError] = useState('');
  const [modelRefresh, setModelRefresh] = useState(0);
  const apiKey = config.apiKey.trim();
  const address = config.baseUrl.trim();
  const baseUrl = /^https:\/\/max2\.jojocode\.com\/?$/i.test(address) ? DEFAULT_URL : address;
  const [historySearch, setHistorySearch] = useState('');

  const requestModels = () => {
    if (apiKey && baseUrl && modelStatus === 'idle') setModelRefresh(v => v + 1);
  };

  const updateConfig = (patch) => {
    setConnectionError('');
    connectionTest.current?.abort();
    if (patch.baseUrl !== undefined || patch.apiKey !== undefined) setModelRefresh(0);
    const nextConfig = { ...config, ...patch };
    setApiStatus('idle');
    if (patch.baseUrl !== undefined && patch.baseUrl.trim() !== address && apiKey) {
      nextConfig.apiKey = '';
      setShowKey(false);
      toast('接口地址已变更，请重新填写密钥');
    }
    setConfig(nextConfig);
    localStorage.setItem('userApiKey', nextConfig.apiKey);
    localStorage.setItem('userBaseUrl', nextConfig.baseUrl);
    localStorage.setItem('userModel', nextConfig.model);
  };

  const loadSessions = useCallback(async () => {
    try {
      const response = await optimizationAPI.listSessions();
      setSessions(response.data?.sessions || response.data || []);
    } catch (error) {
      console.warn('加载历史记录失败', error);
    }
  }, []);

  const checkApi = async () => {
    setConnectionError('');
    connectionTest.current?.abort();
    const controller = new AbortController();
    connectionTest.current = controller;
    setApiStatus('testing');
    try {
      const { data } = await wordFormatterAPI.testPreprocessConnection({
        api_key: apiKey,
        base_url: baseUrl,
        model: config.model.trim(),
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!data.success) throw new Error('所选模型未返回文本');
      setApiStatus('success');
      toast.success('模型连接成功');
    } catch (error) {
      if (controller.signal.aborted) return;
      setApiStatus('error');
      const detail = String(errorText(error));
      const status = error?.response?.status;
      const message = status === 504 || error.code === 'ECONNABORTED'
        ? '模型响应超时，请稍后重试或切换模型。'
        : status === 500 && !error.response.data?.detail
          ? '本地服务连接中断，请确认后端正在运行后重试。'
          : [502, 503].includes(status) ? '模型服务暂时不可用，请稍后重试或切换模型。' : detail;
      setConnectionError(message);
      toast.error(`API 连接失败：${message}`);
    }
  };

  useEffect(() => {
    loadSessions();
    return () => connectionTest.current?.abort();
  }, [loadSessions]);

  useEffect(() => {
    setModels([]);
    setModelError('');
    if (!apiKey || !baseUrl || !modelRefresh) {
      setModelStatus('idle');
      return undefined;
    }

    const controller = new AbortController();
    setModelStatus('loading');
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await wordFormatterAPI.listModels({ api_key: apiKey, base_url: baseUrl }, controller.signal);
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) throw new Error('模型列表格式不正确，请手动输入模型名称');
        setModels([...new Set(data.filter(name => typeof name === 'string').map(name => name.trim()).filter(Boolean))]);
        setModelStatus('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        setModelError(errorText(error));
        setModelStatus('error');
      }
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiKey, baseUrl, modelRefresh]);

  useEffect(() => {
    if (!activeSession) return undefined;

    let disposed = false;
    let timer;
    const pollProgress = async () => {
      try {
        const { data: next } = await optimizationAPI.getSessionProgress(activeSession);
        if (disposed) return;
        setOffline(false);
        setProgress(next);
        if (['completed', 'failed', 'stopped'].includes(next.status)) {
          trackTask(null);
          if (next.status === 'failed') {
            toast.error(next.error_message || '处理失败，请查看任务详情');
          }
          await loadSessions();
          return;
        }
      } catch (error) {
        if (disposed) return;
        if ([404, 410].includes(error.response?.status)) {
          trackTask(null);
          setTaskLink(null);
          setProgress(null);
          toast.error('任务已不存在，已停止查询');
          return;
        }
        setOffline(true);
        timer = window.setTimeout(pollProgress, 5000);
        return;
      }
      if (!disposed) timer = window.setTimeout(pollProgress, 1500);
    };

    pollProgress();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [activeSession, loadSessions]);

  const submit = async () => {
    if (!config.apiKey.trim()) {
      setShowAdvanced(true);
      requestAnimationFrame(() => keyInput.current?.focus());
      toast.error('请先输入 API Key');
      return;
    }
    if (!baseUrl || !config.model.trim()) {
      setShowAdvanced(true);
      toast.error('请填写 Base URL 和模型');
      return;
    }
    if (inputMode === 'text' && !text.trim()) {
      toast.error('请输入要处理的文本');
      return;
    }
    if (inputMode === 'file' && !file) {
      toast.error('请选择要处理的文档');
      return;
    }
    setSubmitting(true);
    try {
      const modelConfig = {
        api_key: apiKey,
        base_url: baseUrl,
        model: config.model.trim(),
      };
      const response = inputMode === 'file'
        ? await optimizationAPI.startOptimizationFile(file, {
            processing_mode: processingMode,
            apiKey,
            baseUrl,
            model: config.model.trim(),
          })
        : await optimizationAPI.startOptimization({
            original_text: text,
            processing_mode: processingMode,
            polish_config: modelConfig,
            enhance_config: modelConfig,
            emotion_config: modelConfig,
          });
      const sessionId = response.data.session_id;
      if (!sessionId) throw new Error('服务未返回任务编号，已保留原文');
      trackTask(sessionId);
      setProgress(response.data);
      if (inputMode === 'text') setText(current => current === text ? '' : current);
      else setFile(current => current === file ? null : current);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadSessions();
      toast.success('任务已开始处理');
    } catch (error) {
      toast.error(`启动失败：${errorText(error)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const stop = async () => {
    if (!activeSession) return;
    setStopping(true);
    try {
      await optimizationAPI.stopSession(activeSession);
      setProgress((current) => ({ ...current, status: 'stopped', elapsed_seconds: null }));
      trackTask(null);
      await loadSessions();
      toast.success('任务已停止');
    } catch (error) {
      toast.error(`停止失败：${errorText(error)}`);
    } finally {
      setStopping(false);
    }
  };

  const selectFile = (selected) => {
    if (!selected) return;
    const allowed = /\.(txt|md|markdown|docx|pdf)$/i.test(selected.name);
    if (!allowed) {
      toast.error('支持 TXT、Markdown、DOCX 和 PDF 文件');
      return;
    }
    setFile(selected);
    setInputMode('file');
  };

  const onFileDragEnter = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDraggingFile(true);
  };

  const onFileDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDraggingFile(false);
  };

  const onFileDragOver = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onFileDrop = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDraggingFile(false);
    const { files } = event.dataTransfer;
    if (files.length !== 1) {
      toast.error('请一次拖入一个文件');
      return;
    }
    selectFile(files[0]);
  };

  const deleteSession = async (session) => {
    if (!window.confirm('确定删除这条历史记录及其结果吗？')) return;
    try {
      await optimizationAPI.deleteSession(session.session_id);
      await loadSessions();
    } catch (error) {
      toast.error(`删除失败：${errorText(error)}`);
    }
  };

  const [limit, setLimit] = useState(8);
  const matches = sessions.filter((session) => {
    const keyword = historySearch.trim().toLowerCase();
    return !keyword || [session.source_filename, session.preview_text, session.session_id]
      .some((value) => String(value || '').toLowerCase().includes(keyword));
  });
  const visibleSessions = matches.slice(0, limit);

  const rawProgress = Number(progress?.progress || 0);
  const percent = Math.floor(Math.max(0, Math.min(100, rawProgress)));
  const elapsed = formatElapsed(progress?.elapsed_seconds);
  const totalSegments = progress?.total_segments || 0;
  const processedSegments = progress?.status === 'completed'
    ? totalSegments
    : Math.min(progress?.current_position || 0, totalSegments);

  return (
    <main className="workspace-shell">
      <header className="workspace-header">
        <div className="workspace-brand">
          <div className="workspace-logo"><Feather size={21} /></div>
          <div><strong>BypassAIGC</strong><span>Writing Studio</span></div>
        </div>
        <div className="workspace-header-actions">
          <button onClick={() => setShowAdvanced(!showAdvanced)} className={`api-badge ${apiStatus === 'success' ? 'is-connected' : ''}`}>
            <span className="api-dot" />
            {apiStatus === 'testing' ? '正在测试 API' : apiStatus === 'success' ? 'API 已连接' : apiStatus === 'error' ? '连接失败' : apiKey ? 'API 已配置' : '配置 API'}
          </button>
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} />
          <button type="button" className="icon-button" onClick={() => setShowAdvanced((value) => !value)} aria-expanded={showAdvanced} aria-controls="workspace-api-config" aria-label="API 配置" title="API 配置">
            <Settings2 size={18} />
          </button>
        </div>
      </header>
      {showAdvanced && <div className="api-settings"><section className="api-panel api-popover" id="workspace-api-config">
        <div className="panel-title"><KeyRound size={17} /><strong>API 配置</strong></div>
        <div className="api-fields">
          <button className="preset" onClick={() => updateConfig({
            baseUrl: DEFAULT_URL, model: DEFAULT_MODEL,
            ...(baseUrl !== DEFAULT_URL ? { apiKey: '' } : {}),
          })}>使用 {DEFAULT_MODEL} · max2.jojocode.com{baseUrl !== DEFAULT_URL && '（切换地址将清空密钥）'}</button>
          {connectionError && <div role="alert" className="connection-error">{connectionError}</div>}
          <label className="api-key-field"><span>API Key</span><div><input ref={keyInput} type={showKey ? 'text' : 'password'} value={config.apiKey} onChange={(event) => updateConfig({ apiKey: event.target.value })} placeholder="请输入 API Key" /><button type="button" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}>{showKey ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
          <label className="api-base-field"><span>Base URL · 更改地址会清空密钥</span><input value={config.baseUrl} onChange={(event) => updateConfig({ baseUrl: event.target.value })} placeholder={DEFAULT_URL} /></label>
          {models.length > 0 && (
            <label className="api-model-picker">
              <span>可用模型</span>
              <select value={models.includes(config.model) ? config.model : ''} onChange={(event) => updateConfig({ model: event.target.value })}>
                <option value="" disabled>从列表选择模型</option>
                {models.map((model) => <option key={model} value={model}>{model}</option>)}
              </select>
            </label>
          )}
          <label><span>模型名称</span><input list="available-models" autoComplete="off" onFocus={requestModels} value={config.model} onChange={(event) => updateConfig({ model: event.target.value })} placeholder="输入或筛选模型" />
            <datalist id="available-models">{models.map(name => <option key={name} value={name} />)}</datalist></label>
          <button type="button" className="test-api-button model-refresh-button" onClick={() => setModelRefresh((value) => value + 1)} disabled={!apiKey || !baseUrl || modelStatus === 'loading'}>
            {modelStatus === 'loading' ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />}{modelStatus === 'loading' ? '获取中…' : models.length ? '刷新模型' : '获取模型列表'}
          </button>
          <div className="model-list-status" role="status">
            {modelStatus === 'loading' && '正在获取模型列表…'}
            {modelStatus === 'ready' && (models.length ? `已获取 ${models.length} 个模型，可从列表选择或手动填写。` : '服务返回了空列表，请手动填写模型。')}
            {modelStatus === 'error' && modelError}
          </div>
          <button type="button" className="test-api-button" onClick={checkApi} disabled={!apiKey || !baseUrl || !config.model.trim() || apiStatus === 'testing'}>
            {apiStatus === 'testing' ? <Loader2 className="spin" size={16} /> : <Activity size={16} />}{apiStatus === 'success' ? '重新测试' : '测试连接'}
          </button>
        </div>
      </section></div>}

      <div className="studio-title">
        <h1>文本工作台</h1>
        <button className="model-chip" onClick={() => setShowAdvanced(!showAdvanced)} title="配置模型">
          <Settings2 size={14} />{config.model || '选择模型'}
        </button>
      </div>

      <div className="workspace-grid">
        <section
          className={`editor-panel ${draggingFile ? 'is-dragging-file' : ''}`}
          onDragEnter={onFileDragEnter}
          onDragOver={onFileDragOver}
          onDragLeave={onFileDragLeave}
          onDrop={onFileDrop}
        >
          <div className="section-heading"><div><p className="eyebrow">STEP 01</p><h2>选择处理方式</h2></div></div>
          <div className="mode-grid">{MODES.map((mode, index) => <button aria-pressed={processingMode === mode.id} key={mode.id} className={`mode-card ${processingMode === mode.id ? 'selected' : ''} accent-${mode.accent}`} onClick={() => { setProcessingMode(mode.id); localStorage.setItem('processingMode', mode.id); }}><span className="mode-check">{processingMode === mode.id && <Check size={13} />}</span>{React.createElement([Wand2, Repeat, Layers, Feather][index], {size: 19})}<strong>{mode.title}</strong><small>{mode.description}</small>{mode.recommended && <em>推荐</em>}</button>)}</div>

          <div className="section-heading input-heading"><div><p className="eyebrow">STEP 02</p><h2>添加内容</h2></div><div className="input-tabs"><button className={inputMode === 'text' ? 'active' : ''} onClick={() => setInputMode('text')}>粘贴文本</button><button className={inputMode === 'file' ? 'active' : ''} onClick={() => setInputMode('file')}>上传文档</button></div></div>
          {inputMode === 'text' ? (
            <textarea aria-label="原文" className="text-editor" value={text} onChange={(event) => setText(event.target.value)} placeholder="在这里粘贴或输入文章内容…" />
          ) : (
            <div className={`drop-zone ${file ? 'has-file' : ''}`}>
              <input ref={fileInputRef} type="file" hidden accept=".txt,.md,.markdown,.docx,.pdf" onChange={(event) => {
                selectFile(event.target.files?.[0]);
                event.target.value = '';
              }} />
              <button type="button" className="choose-file" onClick={() => fileInputRef.current?.click()}>
                {file ? <FileText size={32} /> : <Upload size={30} />}
                <strong>{file ? file.name : '拖拽文件到这里，或点此上传'}</strong>
                <span>{file ? `${(file.size / 1024).toFixed(1)} KB · 点击更换文件` : '支持 TXT、Markdown、DOCX、PDF'}</span>
              </button>
              {file && <button type="button" className="remove-file" onClick={() => setFile(null)}><X size={15} />移除</button>}
            </div>
          )}
          <div className="editor-footer"><span>{inputMode === 'text' ? `${text.length.toLocaleString()} 字 · 可拖入文档` : file ? '已选择 1 个文件' : '尚未选择文件'}</span><div>{activeSession && <button className="stop-button" onClick={stop} disabled={stopping}><Square size={14} />{stopping ? '停止中' : '停止任务'}</button>}<button className="start-button" onClick={submit} disabled={submitting || Boolean(activeSession)}>{submitting ? <Loader2 className="spin" size={17} /> : <Play size={17} fill="currentColor" />}{submitting ? '正在启动…' : activeSession ? '任务处理中' : '开始处理'}</button></div></div>

          {inputMode === 'text' && text && (
            <div className="draft-info">
              <span>{draftStatus}</span>
              <button onClick={() => { if (window.confirm('清空当前文本和暂存草稿？')) setText(''); }}>清空文本</button>
            </div>
          )}
          {taskLink && (
            <div className="task-link">
              <span role="status">{offline ? '进度更新中断，5 秒后重试' : activeSession ? '正在跟踪任务' : statusText(progress?.status)}</span>
              <button onClick={() => navigate('/session/' + encodeURIComponent(taskLink))}>
                {progress?.status === 'completed' ? '查看处理结果 →' : '查看任务详情 →'}
              </button>
            </div>
          )}
          {progress && <div className={`progress-card ${progress.status === 'failed' ? 'is-failed' : ''}`}><div className="progress-top"><div><strong>当前任务</strong><span>{progress.current_stage || statusText(progress.status)}</span></div><b>{percent}%</b></div><div className="progress-track"><i style={{ width: `${percent}%` }} /></div><div className="progress-meta"><span><Clock3 size={14} />{statusText(progress.status)}</span>{elapsed && <span>{progress.status === 'completed' ? '共用时' : '已用时'} {elapsed}</span>}<span>{processedSegments}/{totalSegments || '—'} 段</span></div>{progress.status === 'failed' && (progress.error_message || progress.error) && <p className="progress-error">{progress.error_message || progress.error}</p>}</div>}
        </section>

        <aside className="history-panel"><div className="section-heading"><div><p className="eyebrow">RECENT</p><h2><History size={20} />历史记录</h2></div><span className="history-count">{sessions.length}</span></div><div className="history-search"><Search size={15} /><input value={historySearch} onChange={(event) => { setHistorySearch(event.target.value); setLimit(8); }} aria-label="搜索历史记录" placeholder="搜索历史记录" /></div><div className="history-list">{visibleSessions.length ? visibleSessions.map((session) => <div className={`history-item ${activeSession === session.session_id ? 'active' : ''}`} key={session.session_id} onClick={() => navigate(`/session/${session.session_id}`)}><div className="history-icon">{session.status === 'completed' ? <CheckCircle2 size={17} /> : <FileText size={17} />}</div><div className="history-content"><strong>{session.source_filename || '文本任务'}</strong><span>{statusText(session.status)} · {session.created_at ? new Date(session.created_at).toLocaleDateString() : '刚刚'}</span>{session.status === 'completed' && formatElapsed(session.elapsed_seconds) && <span>用时 {formatElapsed(session.elapsed_seconds)}</span>}</div><button onClick={(event) => { event.stopPropagation(); deleteSession(session); }} title="删除"><Trash2 size={15} /></button></div>) : <div className="empty-history"><History size={28} /><span>{historySearch.trim() ? "没有匹配的记录" : "还没有处理记录"}</span><small>{historySearch.trim() ? "试试其他关键词" : "处理过的文档会显示在这里"}</small></div>}</div>
          {matches.length > limit && <button className="more" onClick={() => setLimit(limit + 8)}>显示更多（剩余 {matches.length - limit} 条）</button>}
        </aside>
      </div>
      <div className="workspace-disclaimer">
        本工具仅用于文本表达辅助与格式整理，处理结果请自行审核并承担最终使用责任。
      </div>
    </main>
  );
}

export default WorkspacePage;
