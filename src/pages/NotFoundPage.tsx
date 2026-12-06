import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="page-message">
      <h1>Page not found</h1>
      <Link className="btn-connect" to="/">
        Back to trading
      </Link>
    </div>
  );
}
