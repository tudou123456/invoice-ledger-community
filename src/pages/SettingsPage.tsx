import { useState, type ReactNode } from 'react';
import { App, Button, Drawer, Form, Input, Select, Space, Tabs, List, Tag, Popconfirm } from 'antd';
import {
  DownOutlined,
  TeamOutlined,
  DatabaseOutlined,
  KeyOutlined,
  HistoryOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useIsMobile } from '@/lib/useMediaQuery';
import { type BusinessSide } from '@/lib/businessTerms';
import { useAuth } from '@/features/auth/AuthContext';
import { api, invalidate, useData } from '@/api/client';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { TemplatePanel } from '@/components/TemplatePanel';
interface SettingsSection {
  key: string;
  title: string;
  icon: ReactNode;
  /** 进入这个页签需要的权限；省略表示仅管理员。 */
  perm?: string;
  panel: ReactNode;
}

function SettingsNavigation({
  groups,
  active,
  onSelect,
}: {
  groups: { title: string; items: SettingsSection[] }[];
  active: string;
  onSelect: (key: string) => void;
}) {
  return (
    <nav className="settings-navigation" aria-label="设置分类">
      {groups.map((group) => (
        <div className="settings-navigation__group" key={group.title}>
          <span>{group.title}</span>
          {group.items.map((section) => (
            <button
              key={section.key}
              type="button"
              aria-current={section.key === active ? 'page' : undefined}
              onClick={() => onSelect(section.key)}
            >
              {section.icon} {section.title}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

function MobileSettingsMenu({
  current,
  groups,
  onSelect,
}: {
  current: SettingsSection;
  groups: { title: string; items: SettingsSection[] }[];
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="settings-mobile-nav"
        aria-label={'切换设置，当前为' + current.title}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(event) => {
          // 让抽屉关闭后焦点回到按钮，避免移动浏览器重新唤起上一项的输入法。
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        {current.icon}
        <span>{current.title}</span>
        <DownOutlined />
      </button>
      <Drawer
        title="切换设置"
        open={open}
        onClose={() => setOpen(false)}
        placement="bottom"
        height="auto"
        rootClassName="settings-sheet"
      >
        <SettingsNavigation
          groups={groups}
          active={current.key}
          onSelect={(key) => {
            setOpen(false);
            if (key !== current.key) onSelect(key);
          }}
        />
      </Drawer>
    </>
  );
}

export default function SettingsPage({
  side,
  password,
}: {
  side: BusinessSide;
  password?: boolean;
}) {
  const { user } = useAuth(),
    isMobile = useIsMobile(),
    client = useQueryClient(),
    { message } = App.useApp(),
    navigate = useNavigate();
  const admin = user?.role === 'admin',
    [params] = useSearchParams(),
    requestedTab = password ? 'password' : params.get('tab');
  const users = useData('/api/users', admin),
    events = useData('/api/audit', admin && requestedTab === 'audit');
  const [form] = Form.useForm();
  const openSection = (key: string) =>
    navigate((side === 'sales' ? '' : '/purchase') + '/settings?tab=' + key);
  const run = async (path: string, body: object, method = 'POST') => {
    try {
      await api('/api/' + path, { method, body });
      if (path === 'password') {
        client.clear();
        window.location.replace('/login');
        return;
      }
      form.resetFields();
      await invalidate(client);
      message.success('已保存');
    } catch (e) {
      message.error((e as Error).message);
    }
  };
  const account = (
    <Form
      layout="vertical"
      style={{ maxWidth: 440 }}
      onFinish={(values) => void run('password', values)}
    >
      <Form.Item name="current" label="原密码" rules={[{ required: true }]}>
        <Input.Password autoComplete="current-password" />
      </Form.Item>
      <Form.Item
        name="password"
        label="新密码"
        rules={[{ required: true, min: 10, max: 128, message: '请设置 10 至 128 位密码' }]}
      >
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit">
        修改密码并重新登录
      </Button>
    </Form>
  );
  const members = (
    <>
      <Form
        layout="inline"
        form={form}
        initialValues={{ role: 'reader' }}
        onFinish={(values) => void run('users', values)}
      >
        <Form.Item name="name" rules={[{ required: true }]}>
          <Input placeholder="账号" maxLength={50} />
        </Form.Item>
        <Form.Item name="password" rules={[{ required: true, min: 10 }]}>
          <Input.Password
            placeholder="初始密码，至少 10 位"
            autoComplete="new-password"
            maxLength={128}
          />
        </Form.Item>
        <Form.Item name="role">
          <Select
            style={{ width: 128 }}
            options={[
              { value: 'reader', label: '只读会计' },
              { value: 'editor', label: '录入员' },
            ]}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          新增成员
        </Button>
      </Form>
      <List
        dataSource={users.data}
        renderItem={(u: any) => (
          <List.Item>
            <Space>
              {u.name}
              <Tag>
                {u.role === 'admin' ? '管理员' : u.role === 'reader' ? '只读会计' : '录入员'}
              </Tag>
              {!u.enabled ? '已停用' : ''}
            </Space>
            {u.role !== 'admin' && (
              <Popconfirm
                title={'确认' + (u.enabled ? '停用' : '启用') + u.name + '？'}
                onConfirm={() => run('users/' + u.id, { enabled: !u.enabled }, 'PATCH')}
              >
                <Button>{u.enabled ? '停用' : '启用'}</Button>
              </Popconfirm>
            )}
          </List.Item>
        )}
      />
    </>
  );
  const sections: SettingsSection[] = [
    { key: 'password', title: '修改密码', icon: <KeyOutlined />, panel: account },
    ...(admin
      ? [
          { key: 'members', title: '成员管理', icon: <TeamOutlined />, panel: members },
          {
            key: 'backup',
            title: '数据备份',
            icon: <DatabaseOutlined />,
            panel: (
              <>
                <p>包含账本、账号与原件，请妥善保管。恢复时请选择新目录。</p>
                <Button type="primary" href="/api/backup">
                  下载完整备份
                </Button>
              </>
            ),
          },
          {
            key: 'templates',
            title: '本地模板',
            icon: <FileTextOutlined />,
            panel: <TemplatePanel />,
          },
          {
            key: 'audit',
            title: '操作记录',
            icon: <HistoryOutlined />,
            panel: (
              <List
                dataSource={events.data}
                renderItem={(e: any) => (
                  <List.Item>
                    {e.createdAt} · {e.name} · {e.action} #{e.recordId}
                  </List.Item>
                )}
              />
            ),
          },
        ]
      : []),
  ];
  const activeSection = sections.find((s) => s.key === requestedTab) ?? sections[0];
  const groups = [{ title: '账号与数据', items: sections }];
  return (
    <Page
      title="系统设置"
      actions={
        isMobile ? (
          <div className="settings-mobile-toolbar">
            <MobileSettingsMenu current={activeSection} groups={groups} onSelect={openSection} />
          </div>
        ) : (
          <PageActions onRefresh={() => void invalidate(client)} />
        )
      }
    >
      <Tabs
        activeKey={activeSection.key}
        className="settings-workspace"
        renderTabBar={() =>
          isMobile ? (
            <></>
          ) : (
            <SettingsNavigation groups={groups} active={activeSection.key} onSelect={openSection} />
          )
        }
        items={sections.map((section) => ({
          key: section.key,
          label: section.title,
          children: (
            <section className="settings-content" aria-label={section.title}>
              <h2>{section.title}</h2>
              {section.panel}
            </section>
          ),
        }))}
      />
    </Page>
  );
}
