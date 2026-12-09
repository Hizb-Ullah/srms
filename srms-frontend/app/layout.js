import { Geist } from 'next/font/google'
import './globals.css'
import { AuthProvider } from '@/context/AuthContext'
import { Toaster } from 'react-hot-toast'

const geist = Geist({ subsets: ['latin'] })

export const metadata = {
  title: 'SRMS - Survey Record Management System',
  description: 'Department of Surveys & Mapping'
}

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning style={{ margin: 0, padding: 0, width: '100%', minHeight: '100%' }}>
      <body
        className={geist.className}
        style={{ margin: 0, padding: 0, width: '100%', minHeight: '100%', overflowX: 'hidden' }}
      >
        <AuthProvider>
          {children}
          <Toaster position="top-right" />
        </AuthProvider>
      </body>
    </html>
  )
}
