import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="card mx-auto mt-16 max-w-md p-8 text-center">
      <p className="text-lg font-bold">Page not found</p>
      <Link to="/" className="btn-primary mt-4">Go home</Link>
    </div>
  )
}
