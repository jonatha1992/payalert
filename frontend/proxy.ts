import { NextResponse, type NextRequest } from 'next/server'
import { getWebSsoProfile } from './lib/server/webSso'

export async function proxy(request: NextRequest) {
    const pathname = request.nextUrl.pathname
    const legacyCallback = pathname === '/auth/callback' || pathname.startsWith('/auth/callback/')

    if (legacyCallback || pathname === '/forgot-password' || pathname === '/reset-password') {
        return NextResponse.redirect(new URL('/login', request.url), 303)
    }

    const isLogin = pathname === '/login'
    const isProtected = pathname === '/dashboard' || pathname.startsWith('/dashboard/') ||
        pathname === '/admin' || pathname.startsWith('/admin/')
    if (!isLogin && !isProtected) return NextResponse.next()

    const profile = await getWebSsoProfile(request)
    if (isProtected && !profile) return NextResponse.redirect(new URL('/login', request.url))
    if (isLogin && profile) return NextResponse.redirect(new URL('/dashboard', request.url))
    return NextResponse.next()
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * - robots.txt and sitemap.xml (public metadata)
         */
        '/((?!_next/static|_next/image|favicon.ico|(?:robots\\.txt|sitemap\\.xml)/?$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
