import { Metadata } from 'next'

export const metadata: Metadata = {
    title: 'Rubric Coach | Avant-Garde Enterprise',
    description:
        'Pacing, outlining, and rubric self-audit workspace for high school and college students. Reverse-scheduled milestones, calendar sync, and status checks—without ghostwriting.',
    alternates: {
        canonical: '/tools/rubric-coach',
    },
}

export default function RubricCoachLayout({ children }: { children: React.ReactNode }) {
    return <>{children}</>
}
