import { Link, isRouteErrorResponse, useRouteError } from 'react-router';

export function ErrorPage() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error';
  return (
    <div className="page-message">
      <h1>Something went wrong</h1>
      <p className="muted">{message}</p>
      <Link className="btn-connect" to="/">
        Back to trading
      </Link>
    </div>
  );
}
