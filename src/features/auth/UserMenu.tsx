import { useLogout } from './useLogout';
import { Button, Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import { KeyOutlined, LogoutOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import './auth.css';

function initialOf(name: string): string {
  return name.trim().charAt(0) || '?';
}

/** 右上角的账号入口：头像、姓名、角色；下拉里改密码、退出。 */
export function UserMenu() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const logout = useLogout();
  if (!user) return null;

  const items: MenuProps['items'] = [
    {
      key: 'who',
      disabled: true,
      label: (
        <div className="user-menu__panel">
          <div className="user-menu__panel-name">{user.displayName}</div>
          <div className="user-menu__panel-meta">
            {user.roleName} · @{user.username}
          </div>
        </div>
      ),
    },
    { type: 'divider' },
    { key: 'password', icon: <KeyOutlined />, label: '修改密码' },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
  ];

  return (
    <Dropdown
      menu={{
        items,
        onClick: ({ key }) => {
          if (key === 'password') navigate('/change-password');
          else if (key === 'logout') logout();
        },
      }}
      trigger={['click']}
      placement="bottomRight"
    >
      <button
        type="button"
        className="user-menu"
        aria-label={`账号菜单：${user.displayName}（${user.roleName}）`}
      >
        <span className="user-menu__avatar" aria-hidden="true">
          {initialOf(user.displayName)}
        </span>
        <span className="user-menu__text">
          <span className="user-menu__name">{user.displayName}</span>
          <span className="user-menu__role">{user.roleName}</span>
        </span>
      </button>
    </Dropdown>
  );
}

/** 手机端左上角抽屉菜单里的账号区：姓名、角色、改密码、退出。 */
export function DrawerUser({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user } = useAuth();
  const logout = useLogout();
  if (!user) return null;
  return (
    <div className="drawer-user">
      <div className="drawer-user__who">
        <span className="drawer-user__avatar" aria-hidden="true">
          {initialOf(user.displayName)}
        </span>
        <div className="drawer-user__identity">
          <div className="drawer-user__name">{user.displayName}</div>
          <div className="drawer-user__role">
            {user.roleName} · @{user.username}
          </div>
        </div>
      </div>
      <div className="drawer-user__actions">
        <Button icon={<KeyOutlined />} onClick={() => onNavigate('/change-password')}>
          修改密码
        </Button>
        <Button danger icon={<LogoutOutlined />} onClick={logout}>
          退出登录
        </Button>
      </div>
    </div>
  );
}
