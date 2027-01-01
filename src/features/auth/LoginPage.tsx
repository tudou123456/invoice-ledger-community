import { useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { AuthFrame, PRODUCT_NAME } from './AuthFrame';
type Fields = { username: string; password: string; code?: string; confirm?: string };
export function LoginPage() {
  const [form] = Form.useForm<Fields>(),
    navigate = useNavigate(),
    client = useQueryClient();
  const [submitting, setSubmitting] = useState(false),
    [error, setError] = useState('');
  async function submit(values: Fields) {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const user = await api('/api/login', {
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
    <AuthFrame title="登录" subtitle={`输入账号和密码进入${PRODUCT_NAME}`}>
      <Form<Fields>
        form={form}
        className="auth-form"
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => void submit(values)}
      >
        <Form.Item
          name="username"
          label="账号"
          rules={[{ required: true, whitespace: true, message: '请输入账号' }]}
        >
          <Input
            size="large"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={50}
            placeholder="请输入账号"
          />
        </Form.Item>
        <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
          <Input.Password
            size="large"
            autoComplete="current-password"
            maxLength={128}
            placeholder="请输入密码"
          />
        </Form.Item>
        {error ? (
          <Alert className="auth-alert" type="error" showIcon role="alert" message={error} />
        ) : null}
        <Button
          className="auth-submit"
          type="primary"
          size="large"
          block
          htmlType="submit"
          loading={submitting}
        >
          登录
        </Button>
      </Form>
    </AuthFrame>
  );
}
