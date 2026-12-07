"use client"

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Lock, GraduationCap } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { Navbar } from '@/components/Navbar'
import { Footer } from '@/components/Footer'
import { RubricCoachApp } from '@/components/rubric-coach/RubricCoachApp'

export default function RubricCoachPage() {
    const [isLoading, setIsLoading] = useState(true)
    const [signedIn, setSignedIn] = useState(false)

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSignedIn(Boolean(session))
            setIsLoading(false)
        })
    }, [])

    return (
        <main className="min-h-screen bg-background text-foreground">
            <Navbar />
            <section className="pt-32 pb-24 px-4">
                <div className="container mx-auto max-w-6xl">
                    {isLoading ? (
                        <div className="flex justify-center py-32">
                            <Loader2 className="w-8 h-8 animate-spin text-accent" />
                        </div>
                    ) : signedIn ? (
                        <RubricCoachApp />
                    ) : (
                        <div className="max-w-xl mx-auto text-center py-24">
                            <GraduationCap className="w-12 h-12 text-accent mx-auto mb-6" />
                            <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase mb-4">
                                Rubric <span className="text-accent">Coach</span>
                            </h1>
                            <p className="text-white/50 mb-10">
                                Turn your syllabus and rubrics into a reverse-scheduled plan that finishes days early.
                                Rubric Coach guides your process. It never writes your paper.
                            </p>
                            <Link
                                href="/login"
                                className="inline-flex items-center gap-2 px-8 py-4 bg-white text-black font-black uppercase tracking-widest text-xs hover:bg-accent transition-colors"
                            >
                                <Lock size={16} /> Sign in to start
                            </Link>
                        </div>
                    )}
                </div>
            </section>
            <Footer />
        </main>
    )
}
