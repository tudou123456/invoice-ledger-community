import { Drawer, Empty } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import { quickActionsOf, type AppSide } from '@/lib/navigation';

interface MobileQuickSheetProps {
  open: boolean;
  onClose: () => void;
  side?: AppSide;
}

export function MobileQuickSheet({ open, onClose, side = 'sales' }: MobileQuickSheetProps) {
  const navigate = useNavigate();
  const can = useCan();
  const actions = quickActionsOf(side, can);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="bottom"
      height="auto"
      closable={false}
      rootClassName="quick-sheet"
      styles={{
        body: { padding: '8px 16px calc(20px + env(safe-area-inset-bottom))' },
      }}
    >
      <div className="quick-sheet__handle" />
      <div className="quick-sheet__title">快速登记</div>
      {actions.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="当前账号没有登记权限，如需开通请联系管理员"
        />
      ) : (
        <div className="quick-sheet__grid">
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              className="quick-action"
              onClick={() => {
                onClose();
                navigate(action.path);
              }}
            >
              <span className={`quick-action__icon quick-action__icon--${action.tone}`}>
                {action.icon}
              </span>
              <span className="quick-action__text">
                <strong>{action.label}</strong>
                <small>{action.description}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </Drawer>
  );
}
