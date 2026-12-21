import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App, Button, Input, Modal } from 'antd';
import {
  CheckCircleFilled,
  ExclamationCircleFilled,
  SendOutlined,
  SettingOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type { GroupItem } from '@shared/types';
import { ApiError, pingGroup, toApiError } from '@/api';
import { CopyButton, Notice } from '@/components/ui';
import { formatFullDate } from '@/utils/time';

const { TextArea } = Input;

interface PingResult {
  messageId: string;
  text: string;
  sentAt: string;
}

interface PingModalProps {
  open: boolean;
  group: GroupItem | null;
  onClose: () => void;
  onSent?: () => void;
}

function buildDefaultText(group: GroupItem | null): string {
  const project = group?.projectName || group?.name || '本项目';
  return `【AI 项目经理】测试消息：本项目群已接入 AI 虚拟项目经理。项目：${project}。后续在群里 @我 即可查询项目进展、整理任务。`;
}

export function PingModal({ open, group, onClose, onSent }: PingModalProps) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<PingResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (!open) return;
    setText(buildDefaultText(group));
    setResult(null);
    setError(null);
    setSending(false);
  }, [open, group]);

  const handleCancel = () => {
    if (sending) return;
    onClose();
  };

  const handleSend = async () => {
    if (!group || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await pingGroup(group.id, text);
      setResult(response);
      message.success('测试消息已发送');
      onSent?.();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setSending(false);
    }
  };

  const goConfig = () => {
    onClose();
    navigate('/config?section=feishu');
  };

  const goGroups = () => {
    onClose();
    navigate('/groups');
  };

  const notConfigured = error?.code === 'FEISHU_NOT_CONFIGURED';
  const archived = error?.code === 'GROUP_ARCHIVED';

  return (
    <Modal
      open={open}
      onCancel={handleCancel}
      footer={null}
      centered
      width={580}
      maskClosable={!sending}
      closable={!sending}
      className="fspm-modal ping-modal"
      title={
        <div className="modal-heading">
          <span className="eyebrow">
            <span className="eyebrow__mark" aria-hidden="true" />
            SEND TEST MESSAGE
          </span>
          <span className="modal-heading__title">{result ? '测试消息已发送' : '发送测试消息'}</span>
          <span className="modal-heading__desc">
            {result
              ? '消息已通过飞书开放接口发出，可在项目群中确认接收情况。'
              : '向项目群发送一条测试消息，验证机器人与群会话的连通性；不会保存到任务或周报。'}
          </span>
        </div>
      }
    >
      {result ? (
        <div className="ping-success">
          <div className="ping-success__hero">
            <span className="ping-success__icon" aria-hidden="true">
              <CheckCircleFilled />
            </span>
            <div>
              <div className="ping-success__title">已发送至「{group?.projectName || '项目群'}」</div>
              <div className="ping-success__sub">飞书接口已受理，消息 ID 如下。若群内未收到，请确认机器人已加入该群。</div>
            </div>
          </div>
          <dl className="kv-grid">
            <div className="kv kv--wide">
              <dt className="kv__label">消息 ID（messageId）</dt>
              <dd className="kv__value">
                <span className="mono-inline">
                  <code className="mono">{result.messageId}</code>
                  <CopyButton text={result.messageId} label="复制消息 ID" successText="已复制消息 ID" />
                </span>
              </dd>
            </div>
            <div className="kv">
              <dt className="kv__label">发送时间</dt>
              <dd className="kv__value">{formatFullDate(result.sentAt)}</dd>
            </div>
            <div className="kv">
              <dt className="kv__label">目标会话</dt>
              <dd className="kv__value mono">{group?.chatId || '—'}</dd>
            </div>
          </dl>
          <div className="ping-sent-text">
            <div className="ping-sent-text__label">已发送内容</div>
            <p>{result.text}</p>
          </div>
          <Notice tone="info">
            没有在群里看到消息？请检查机器人是否已加入该群、应用是否已开通机器人消息权限，并确认飞书应用已发布可用版本。
          </Notice>
          <div className="modal-actions">
            <Button
              onClick={() => {
                setResult(null);
                setError(null);
                setText(buildDefaultText(group));
              }}
            >
              再发一条
            </Button>
            <Button type="primary" onClick={onClose}>
              完成
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="ping-context">
            <div className="ping-context__row">
              <span className="ping-context__label">目标项目群</span>
              <span className="ping-context__value">{group?.projectName || '—'}</span>
            </div>
            <div className="ping-context__row">
              <span className="ping-context__label">飞书会话 ID</span>
              <span className="ping-context__value mono-inline">
                <code className="mono">{group?.chatId || '—'}</code>
                {group?.chatId ? <CopyButton text={group.chatId} label="复制会话 ID" successText="已复制会话 ID" /> : null}
              </span>
            </div>
          </div>

          {error ? (
            notConfigured ? (
              <Notice
                tone="warn"
                title="飞书应用尚未配置，暂时无法发送"
                icon={<WarningOutlined />}
                action={
                  <Button type="primary" size="small" icon={<SettingOutlined />} onClick={goConfig}>
                    去配置中心
                  </Button>
                }
              >
                <p>发送测试消息需要先在「配置中心 → 飞书应用与事件接入」填写飞书 App ID 与 App Secret。</p>
                <p>完成配置并测试凭据通过后，回到这里即可重新发送。当前服务端返回：{error.message}</p>
              </Notice>
            ) : archived ? (
              <Notice
                tone="warn"
                title="该群组已归档，不能发送测试消息"
                icon={<WarningOutlined />}
                action={
                  <Button size="small" onClick={goGroups}>
                    返回群组列表
                  </Button>
                }
              >
                <p>{error.message}</p>
                <p>如需继续使用，可在群组列表中重新启用该群组后再发送测试消息。</p>
              </Notice>
            ) : (
              <Notice tone="danger" title="测试消息发送失败" icon={<ExclamationCircleFilled />}>
                <p>{error.message}</p>
                <p>
                  常见原因：飞书 App ID / App Secret 不正确或已失效、机器人尚未加入该群、应用未开通机器人消息权限。可先到配置中心测试飞书凭据。
                </p>
                <div className="notice-inline-actions">
                  <Button size="small" icon={<SettingOutlined />} onClick={goConfig}>
                    检查飞书配置
                  </Button>
                </div>
              </Notice>
            )
          ) : null}

          <div className="field">
            <div className="field__head">
              <label htmlFor="ping-text">消息内容</label>
              <span className="field__aside">自定义文案 · 最多 1000 字</span>
            </div>
            <TextArea
              id="ping-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="可自定义测试消息文案；清空后由系统生成默认测试文案。"
              autoSize={{ minRows: 4, maxRows: 7 }}
              maxLength={1000}
              showCount
              disabled={sending}
            />
            <div className="field__hint">消息将以群内普通文本消息发送，建议说明项目名称与后续 @ 机器人的使用方式。</div>
          </div>

          <div className="modal-actions">
            <Button onClick={handleCancel} disabled={sending}>
              取消
            </Button>
            <Button
              type="primary"
              icon={<SendOutlined />}
              loading={sending}
              onClick={() => void handleSend()}
              disabled={!group}
            >
              {sending ? '发送中…' : '发送测试消息'}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
