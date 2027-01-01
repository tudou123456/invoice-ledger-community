import { useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { AuthFrame } from './AuthFrame';
import { useAuth } from './AuthContext';
type Fields = { username: string; password: string; code?: string; confirm?: string };
export function SetupPage() {
  const [form] = Form.useForm<Fields>(),
    navigate = useNavigate(),
    client = useQueryClient();
  const { codeRequired } = useAuth();
  const [submitting, setSubmitting] = useState(false),
    [error, setError] = useState('');
  async function submit(values: Fields) {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const user = await api('/api/setup', {
        method: 'POST',
        body: { name: values.username.trim(), password: values.password, code: values.code },
      });
      client.removeQueries({ queryKey: ['records'] });
      client.setQueryData(['session'], { user, setup: false, codeRequired: false });
      navigate('/', { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <AuthFrame
      title="创建管理员账号"
      subtitle="系统里还没有账号。先创建一个管理员，之后由管理员给同事建账号、分配权限。"
      footer="管理员拥有全部权限，包括账号、权限和数据备份。请记好这个账号的密码。"
    >
      <Form<Fields>
        form={form}
        className="auth-form"
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => void submit(values)}
      >
        <Form.Item
          name="username"
          label="管理员账号"
          extra="用于登录和操作记录"
          rules={[{ required: true, whitespace: true, message: '请输入账号' }]}
        >
          <Input
            size="large"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={50}
            placeholder="例如 admin"
          />
        </Form.Item>
        {codeRequired && (
          <Form.Item
            name="code"
            label="初始化码"
            extra="在本次启动服务的窗口中查看初始化码"
            rules={[{ required: true }]}
          >
            <Input size="large" placeholder="输入本次启动的初始化码" autoComplete="off" />
          </Form.Item>
        )}
        <Form.Item
          name="password"
          label="密码"
          extra="至少 10 个字符"
          rules={[{ required: true, min: 10, message: '至少 10 个字符' }]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            maxLength={128}
            placeholder="请输入密码"
          />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="确认密码"
          dependencies={['password']}
          rules={[
            { required: true, message: '请再输入一次密码' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) return Promise.resolve();
                return Promise.reject(new Error('两次输入的密码不一致'));
              },
            }),
          ]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            maxLength={128}
            placeholder="请再输入一次"
          />
        </Form.Item>
        {error ? (
          <Alert
            className="auth-alert"
            type="error"
            showIcon
            role="alert"
            message={error}
            action={
              error.includes('登录') ? (
                <Button size="small" onClick={() => navigate('/login')}>
                  去登录
                </Button>
              ) : null
            }
          />
        ) : null}
        <Button
          className="auth-submit"
          type="primary"
          size="large"
          block
          htmlType="submit"
          loading={submitting}
        >
          创建并进入系统
        </Button>
      </Form>
    </AuthFrame>
  );
}
