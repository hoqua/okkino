import Link from 'next/link'
import { SignOutButton } from '@clerk/nextjs'

// Always render the admin from the live DB. Clerk 5 made every route dynamic as a side effect;
// Clerk 7 does not, which turned the product list into a build-time snapshot.
export const dynamic = 'force-dynamic'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="drawer lg:drawer-open">
      <input id="my-drawer-2" type="checkbox" className="drawer-toggle" />
      <div className="drawer-content flex flex-col  p-12">
        {/* Page content here */}

        {children}
      </div>
      <div className="drawer-side">
        <label htmlFor="my-drawer-2" className="drawer-overlay"></label>
        <ul className="menu bg-base-200 text-base-content h-full w-80 p-4">
          {/* Sidebar content here */}
          <li>
            <Link href={'/dashboard'}>Dashboard</Link>
          </li>
          <li>
            <Link href={'/dashboard/order'}>Orders</Link>
          </li>
          <li>
            <SignOutButton redirectUrl="/sign-in" />
          </li>
        </ul>
      </div>
    </div>
  )
}
