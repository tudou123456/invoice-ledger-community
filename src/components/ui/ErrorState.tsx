import { Button, Result } from 'antd';

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export function ErrorState({ title = '加载失败', message, onRetry }: ErrorStateProps) {
  return (
    <div className="ui-error">
      <Result
        status="warning"
        title={title}
        subTitle={message ?? '请检查服务是否正常运行，然后重试。'}
        extra={
          onRetry ? (
            <Button type="primary" onClick={onRetry}>
              重新加载
            </Button>
          ) : null
        }
      />
    </div>
  );
}
