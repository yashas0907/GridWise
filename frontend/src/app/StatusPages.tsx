import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { EmptyState, ErrorPanel } from '../design'
import { LogoMark } from './Logo'

export function NotFoundPage() {
  return (
    <EmptyState
      title="This page does not exist"
      description="The address may be mistyped, or the page has moved."
      action={
        <Link to="/command" className="text-sm font-medium text-accent hover:underline">
          Go to the Command Center
        </Link>
      }
    />
  )
}

/** Shown when a route fails to load or render. */
export function RouteErrorPage() {
  const error = useRouteError()
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'The page could not be displayed.'
  return (
    <div className="mx-auto max-w-xl px-6 py-16">
      <ErrorPanel error={new Error(message)} onRetry={() => window.location.reload()} />
      <Link to="/command" className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
        Go to the Command Center
      </Link>
    </div>
  )
}

/** First paint while the first route's code loads. */
export function AppLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center" aria-busy>
      <span className="flex items-center gap-3 text-sm text-fg-muted">
        <LogoMark palette="app" />
        Loading GridWise
      </span>
    </div>
  )
}
