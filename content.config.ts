import { defineContentConfig, defineCollection, property } from '@nuxt/content'
import { z } from 'zod'

// .optional() comes after property(): zod 4 can't convert property(z.string().optional()), and @nuxt/content then drops
// all the fields of the collection, with only an error in the build logs
const createLinkSchema = () => z.object({
    label: z.string().optional(),
    to: z.string().nonempty(),
    icon: property(z.string()).editor({ input: 'icon' }).optional(),
    tooltip: z.string().optional()
})

const createButtonSchema = () => z.object({
    label: z.string().optional(),
    to: z.string().optional(),
    icon: property(z.string()).editor({ input: 'icon' }).optional(),
    tooltip: z.string().optional()
})

export const projectItemSchema = z.object({
    title: z.string().nonempty(),
    description: z.string().nonempty(),
    detailed_description: z.string().nonempty(),
    key_features: z.object({
        title: z.string().nonempty(),
        features: z.array(z.string().nonempty())
    }),
    github_button: createButtonSchema().optional(),
    demo_button: createButtonSchema().optional(),
    private_button: createButtonSchema().optional(),
    is_current_site: z.boolean().optional(),
    image: z.string().nonempty(),
    main_stack: z.array(z.string().nonempty()),
    stack: z.array(z.object({
        title: z.string().nonempty(),
        logo: z.string().nonempty()
    }))
})

export type ProjectItem = z.infer<typeof projectItemSchema>

export const contactFormSchema = z.object({
    fullname: z.object({
        label: z.string().nonempty(),
        placeholder: z.string().nonempty(),
        alert: z.string().nonempty()
    }),
    email: z.object({
        label: z.string().nonempty(),
        placeholder: z.string().nonempty(),
        alert: z.string().nonempty()
    }),
    subject: z.object({
        label: z.string().nonempty(),
        placeholder: z.string().nonempty(),
        alert: z.string().nonempty()
    }),
    message: z.object({
        label: z.string().nonempty(),
        placeholder: z.string().nonempty(),
        alert: z.string().nonempty()
    }),
    submit: z.object({
        label: z.string().nonempty(),
        alert: z.string().nonempty(),
        success: z.string().nonempty()
    }),
    draft: z.object({
        label: z.string().nonempty(),
        short_label: z.string().nonempty(),
        restore: z.string().nonempty()
    })
})

export type ContactForm = z.infer<typeof contactFormSchema>

export default defineContentConfig({
    collections: {
        seo: defineCollection({
            type: 'page',
            source: '**/seo.yml',
            schema: z.object({
                title: z.string().nonempty(),
                description: z.string().nonempty(),
                author: z.string().nonempty(),

                ogTitle: z.string().nonempty(),
                ogDescription: z.string().nonempty(),
                ogImage: z.string().nonempty(),
                ogUrl: z.string().nonempty(),
                ogSiteName: z.string().nonempty(),

                schemaOrg: z.object({
                    person: z.object({
                        name: z.string().nonempty(),
                        jobTitle: z.string().nonempty(),
                        url: z.string().nonempty()
                    })
                })
            })
        }),
        header: defineCollection({
            type: 'page',
            source: '**/header.yml',
            schema: z.object({
                links: z.array(createLinkSchema()),
                language_label: z.string().nonempty()
            })
        }),
        index: defineCollection({
            type: 'page',
            source: '**/index.yml',
            schema: z.object({
                seo: z.object({
                    title: z.string().nonempty(),
                    description: z.string().nonempty()
                }),
                hero: z.object({
                    headline: z.string().nonempty(),
                    title: z.string().nonempty(),
                    description: z.string().nonempty(),
                    button: createButtonSchema()
                }),
                about: z.object({
                    title: z.string().nonempty(),
                    skills: z.array(z.object({
                        title: z.string().nonempty(),
                        image: z.string().nonempty(),
                        items: z.array(z.object({
                            title: z.string().nonempty(),
                            description: z.string().nonempty(),
                            logo: z.string().nonempty()
                        }))
                    })),
                    stack: z.object({
                        title: z.string().nonempty(),
                        items: z.array(z.string()).min(1)
                    }),
                    copy_email: z.object({
                        title: z.string().nonempty(),
                        email_label: z.string().nonempty(),
                        button_default: z.string().nonempty(),
                        button_success: z.string().nonempty(),
                    }),
                    tools: z.object({
                        title: z.string().nonempty(),
                        items: z.array(z.object({
                            title: z.string().nonempty(),
                            logo: z.string().nonempty()
                        }))
                    })
                }),
                projects: z.object({
                    title: z.string().nonempty(),
                    modal_title: z.string().nonempty(),
                    items: z.array(projectItemSchema)
                }),
                contact: z.object({
                    title: z.string().nonempty(),
                    subtitle: z.string().nonempty(),
                    description: z.string().nonempty(),
                    email_button: createButtonSchema(),
                    linkedin_button: createButtonSchema(),
                    github_button: createButtonSchema(),
                    form: contactFormSchema
                })
            })
        }),
        about_me: defineCollection({
            type: 'page',
            source: '**/about_me.md',
            schema: z.object({
                title: z.string().nonempty(),
            })
        }),
        error: defineCollection({
            type: 'page',
            source: '**/error.yml',
            schema: z.object({
                back_home: z.string().nonempty(),
                default: z.object({
                    status_message: z.string().nonempty(),
                    message: z.string().nonempty()
                }),
                codes: z.array(z.object({
                    code: z.number(),
                    status_message: z.string().nonempty(),
                    message: z.string().nonempty()
                }))
            })
        }),
        footer: defineCollection({
            type: 'page',
            source: '**/footer.yml',
            schema: z.object({
                description: z.string().nonempty(),
                social_media_links: z.array(createLinkSchema()),
                nav_links_title: z.string().nonempty(),
                nav_links: z.array(createLinkSchema()),
                skills_title: z.string().nonempty(),
                skills: z.array(z.string()).min(1),
                contact: z.object({
                    title: z.string().nonempty(),
                    adress: z.string().nonempty(),
                    email: z.string().nonempty()
                }),
                copyright: z.string().nonempty()
            })
        })
    }
})