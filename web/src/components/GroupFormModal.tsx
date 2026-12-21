import { useEffect, useState } from 'react';
import { App, Button, Form, Input, Modal, Segmented } from 'antd';
import { ExclamationCircleFilled, LockOutlined } from '@ant-design/icons';
import { CHAT_ID_PATTERN } from '@shared/constants';
import type { GroupCreateInput, GroupItem, GroupStatus, GroupUpdateInput } from '@shared/types';
import { createGroup, updateGroup } from '@/api';
import { CopyButton } from '@/components/ui';
import { isHttpUrl, parseFieldErrors, parseOpenIds } from '@/utils/misc';
import { toApiError } from '@/api';

const { TextArea } = Input;

export type GroupFormMode = 'create' | 'edit';

interface GroupFormValues {
  chatId: string;
  projectName: string;
  name: string;
  description: string;
  adminOpenIds: string;
  bitableUrl: string;
  status: GroupStatus;
}

const EMPTY_VALUES: GroupFormValues = {
  chatId: '',
  projectName: '',
  name: '',
  description: '',
  adminOpenIds: '',
  bitableUrl: '',
  status: 'active',
};

const FIELD_KEYS: Array<keyof GroupFormValues> = [
  'chatId',
  'projectName',
  'name',
  'description',
  'adminOpenIds',
  'bitableUrl',
  'status',
];

interface GroupFormModalProps {
  open: boolean;
  mode: GroupFormMode;
  group?: GroupItem | null;
  onClose: () => void;
  onCreated?: (group: GroupItem) => void;
  onUpdated?: (group: GroupItem) => void;
}

export function GroupFormModal({ open, mode, group, onClose, onCreated, onUpdated }: GroupFormModalProps) {
  const [form] = Form.useForm<GroupFormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGeneralError(null);
    setSubmitting(false);
    form.resetFields();
    if (mode === 'edit' && group) {
      form.setFieldsValue({
        chatId: group.chatId,
        projectName: group.projectName || '',
        name: group.name || '',
        description: group.description || '',
        adminOpenIds: (group.adminOpenIds ?? []).join('\n'),
        bitableUrl: group.bitableUrl || '',
        status: group.status,
      });
    } else {
      form.setFieldsValue(EMPTY_VALUES);
    }
  }, [open, mode, group, form]);

  const handleCancel = () => {
    if (submitting) return;
    setGeneralError(null);
    form.resetFields();
    onClose();
  };

  const handleFinish = async (values: GroupFormValues) => {
    if (submitting) return;
    setGeneralError(null);

    const parsed = parseOpenIds(values.adminOpenIds || '');
    if (parsed.invalid.length) {
      form.setFields([
        {
          name: 'adminOpenIds',
          errors: [
            `以下 Open ID 格式不正确：${parsed.invalid.join('、')}。应以 ou_ 开头，仅包含字母与数字，长度 8–64 位。`,
          ],
        },
      ]);
      return;
    }

    const projectName = values.projectName.trim();
    const name = values.name.trim() || projectName;
    const bitableUrl = values.bitableUrl.trim();
    const common: GroupUpdateInput = {
      projectName,
      name,
      description: (values.description || '').trim(),
      adminOpenIds: parsed.ids,
      bitableUrl,
      status: values.status,
    };

    setSubmitting(true);
    try {
      if (mode === 'create') {
        const payload: GroupCreateInput = { ...common, chatId: values.chatId.trim() };
        const created = await createGroup(payload);
        message.success('项目群已接入，可以发送测试消息验证连通性');
        onCreated?.(created);
      } else {
        if (!group) {
          setGeneralError('未找到要编辑的群组，请刷新后重试。');
          return;
        }
        const updated = await updateGroup(group.id, common);
        message.success('群组信息已更新');
        onUpdated?.(updated);
      }
      onClose();
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === 'CHAT_ID_EXISTS') {
        form.setFields([{ name: 'chatId', errors: [apiError.message] }]);
        setGeneralError('该会话 ID 已接入，请直接编辑现有群组，或更换会话 ID。');
      } else {
        const fieldErrors = parseFieldErrors(apiError.details);
        const updates: Array<{ name: keyof GroupFormValues; errors: string[] }> = [];
        const seen = new Set<string>();
        for (const [path, errorText] of Object.entries(fieldErrors)) {
          const base = path.split('.')[0];
          if ((FIELD_KEYS as string[]).includes(base) && !seen.has(base)) {
            seen.add(base);
            updates.push({ name: base as keyof GroupFormValues, errors: [errorText] });
          }
        }
        if (updates.length) {
          form.setFields(updates);
          setGeneralError('部分字段校验未通过，请检查标红项后重试。');
        } else if (apiError.status === 404 || apiError.code === 'GROUP_NOT_FOUND') {
          setGeneralError('群组不存在或已被移除，请刷新列表后重试。');
        } else {
          setGeneralError(apiError.message);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={handleCancel}
      footer={null}
      centered
      width={700}
      forceRender
      maskClosable={!submitting}
      closable={!submitting}
      className="fspm-modal group-modal"
      title={
        <div className="modal-heading">
          <span className="eyebrow">
            <span className="eyebrow__mark" aria-hidden="true" />
            {mode === 'create' ? 'CONNECT PROJECT GROUP' : 'EDIT PROJECT GROUP'}
          </span>
          <span className="modal-heading__title">{mode === 'create' ? '接入项目群' : '编辑项目群'}</span>
          <span className="modal-heading__desc">
            {mode === 'create'
              ? '用飞书会话 ID（oc_…）唯一识别项目群。接入后即可在后台管理项目、查看任务与归档。'
              : '更新项目展示信息、管理员与状态；飞书会话 ID 是唯一标识，接入后不可修改。'}
          </span>
        </div>
      }
    >
      <Form<GroupFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        colon={false}
        onFinish={(values) => void handleFinish(values)}
        className="fspm-form"
        initialValues={EMPTY_VALUES}
      >
        {mode === 'edit' && group ? (
          <div className="form-readonly">
            <div className="form-readonly__head">
              <span className="form-readonly__label">
                <LockOutlined aria-hidden="true" /> 飞书会话 ID
              </span>
              <span className="form-readonly__hint">唯一标识 · 不可修改</span>
            </div>
            <div className="form-readonly__value">
              <code className="mono">{group.chatId}</code>
              <CopyButton text={group.chatId} label="复制会话 ID" successText="已复制会话 ID" />
            </div>
          </div>
        ) : (
          <Form.Item
            name="chatId"
            label="飞书会话 ID"
            rules={[
              { required: true, message: '请输入飞书会话 ID' },
              {
                pattern: CHAT_ID_PATTERN,
                message: '会话 ID 应类似 oc_2d8675756450c9ca16ac1aeacd92c5e2（以 oc_ 开头，8–64 位字母或数字）',
              },
            ]}
            extra="用飞书会话 ID 唯一识别项目群；可在飞书群设置或开放平台调试工具中获取。"
          >
            <Input
              id="group-chat-id"
              placeholder="oc_2d8675756450c9ca16ac1aeacd92c5e2"
              autoComplete="off"
              spellCheck={false}
              onChange={() => setGeneralError(null)}
            />
          </Form.Item>
        )}

        <div className="form-row">
          <Form.Item
            name="projectName"
            label="项目名称"
            rules={[
              { required: true, whitespace: true, message: '请输入项目名称' },
              { max: 200, message: '项目名称最多 200 个字符' },
            ]}
            className="form-col"
          >
            <Input
              id="group-project-name"
              placeholder="例如：官网 3.0 改版"
              maxLength={200}
              onChange={() => setGeneralError(null)}
            />
          </Form.Item>
          <Form.Item
            name="name"
            label="飞书群名称"
            rules={[{ max: 200, message: '飞书群名称最多 200 个字符' }]}
            extra="选填；留空时使用项目名称作为群名称。"
            className="form-col"
          >
            <Input id="group-name" placeholder="例如：官网改版项目组" maxLength={200} />
          </Form.Item>
        </div>

        <Form.Item
          name="description"
          label="项目说明"
          rules={[{ max: 2000, message: '项目说明最多 2000 个字符' }]}
          extra="选填；用一两句话说明项目目标与范围，方便在群组详情与总览中快速识别。"
        >
          <TextArea
            id="group-description"
            placeholder="例如：围绕官网 3.0 改版，完成视觉升级、组件库建设与灰度上线。"
            autoSize={{ minRows: 2, maxRows: 5 }}
            maxLength={2000}
            showCount
          />
        </Form.Item>

        <div className="form-row">
          <Form.Item
            name="adminOpenIds"
            label="群管理员 Open IDs（选填）"
            extra="每行一个或用逗号分隔，均需以 ou_ 开头；可留空。"
            className="form-col"
            rules={[
              {
                validator: async (_rule, value: string | undefined) => {
                  const parsed = parseOpenIds(value || '');
                  if (parsed.invalid.length) {
                    throw new Error(`Open ID 格式不正确：${parsed.invalid[0]}`);
                  }
                },
              },
            ]}
          >
            <TextArea
              id="group-admin-ids"
              placeholder={'ou_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\nou_yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy'}
              autoSize={{ minRows: 3, maxRows: 6 }}
              spellCheck={false}
              className="mono-input"
            />
          </Form.Item>
          <Form.Item
            name="bitableUrl"
            label="多维表格链接（选填）"
            className="form-col"
            extra="项目群绑定的飞书多维表格地址，需以 http(s):// 开头。"
            rules={[
              {
                validator: async (_rule, value: string | undefined) => {
                  const text = (value || '').trim();
                  if (text && !isHttpUrl(text)) throw new Error('请输入 http(s):// 开头的有效链接');
                },
              },
            ]}
          >
            <Input
              id="group-bitable-url"
              placeholder="https://xxx.feishu.cn/base/..."
              autoComplete="off"
              spellCheck={false}
              prefix={<span className="input-prefix-tag">URL</span>}
            />
          </Form.Item>
        </div>

        <Form.Item
          name="status"
          label="群组状态"
          extra="运行中：参与周报、提醒与归档策略；已暂停：暂停参与自动化；已归档：项目下线留档。"
        >
          <Segmented
            block
            options={[
              { label: '运行中', value: 'active' },
              { label: '已暂停', value: 'paused' },
              { label: '已归档', value: 'archived' },
            ]}
          />
        </Form.Item>

        {generalError ? (
          <div className="form-error" role="alert">
            <ExclamationCircleFilled aria-hidden="true" />
            <span>{generalError}</span>
          </div>
        ) : null}

        <div className="modal-actions">
          <Button onClick={handleCancel} disabled={submitting}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            {mode === 'create' ? '接入项目群' : '保存修改'}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
