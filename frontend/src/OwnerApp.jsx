import { lazy, Suspense } from 'react'
const App = lazy(() => import('./App.jsx'))

export default function OwnerApp({resetToken}) {
  return <Suspense fallback={<main role="status" className="boot">ShopReply</main>}><App resetToken={resetToken} /></Suspense>
}

