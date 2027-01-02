import Alert from '@tod-workspace/ui/components/Alert';

const ConnectionNotice = () => {
  return (
    <div className='shrink-0 px-5 pb-3'>
      <Alert className='flex min-h-11 items-center bg-destructive/10 px-3.5 py-1.5 ring-destructive/45'>
        <p className='text-pretty'>
          <span className='font-medium text-destructive'>
            和 Studio server 的連線中斷，正在重新連線。
          </span>
          畫面是最後收到的資料，還沒儲存的修改會保留。
        </p>
      </Alert>
    </div>
  );
};

export default ConnectionNotice;
