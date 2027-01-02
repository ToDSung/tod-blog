import type { ComponentProps, MouseEvent } from 'react';

interface LinkProps extends ComponentProps<'a'> {
  href: string;
}

const Link = ({ href, ...props }: LinkProps) => {
  const navigate = (event: MouseEvent) => {
    event.preventDefault();
    window.history.pushState(null, '', href);
  };
  return <a href={href} {...props} onClick={navigate} />;
};

export default Link;
